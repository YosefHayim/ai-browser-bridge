import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { askBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import type { CliOptionValues } from "@/cli/parse-args.ts";
import type { SiteId } from "@/providers/sites/chat-site.ts";
import { runRelay } from "./command.ts";
import {
  findRelayConversationId,
  type RelayMessage,
  relayConversation,
  type SideAsk,
} from "./conversation.ts";
import {
  createRelaySide,
  type RelayPlan,
  readRoundLimit,
  refuseOneSiteRelay,
} from "./plan.ts";
import {
  createAnsweringPrompt,
  createOpeningPrompt,
  isAgreementReply,
} from "./prompts.ts";

// The background Chrome process is the boundary to the real browser tabs. Every
// other export of the module stays real.
vi.mock(import("@/background-chrome/send-call.ts"), async (importOriginal) => {
  const sendCallModule = await importOriginal();

  return { ...sendCallModule, askBackgroundChrome: vi.fn() };
});

// Stands in for the browser: each site answers from its own list of replies,
// always from the same chat address, and every message it was sent is kept.
interface ScriptedSite {
  replies: string[];
  conversationUrl: string;
}

function createScriptedBrowser(sites: Partial<Record<SiteId, ScriptedSite>>) {
  const sentAsks: SideAsk[] = [];

  async function askRelaySide(sideAsk: SideAsk): Promise<ChatReply> {
    sentAsks.push(sideAsk);

    const scriptedSite = sites[sideAsk.site];
    const reply = scriptedSite?.replies.shift();

    if (scriptedSite == null || reply == null) {
      throw new Error(`${sideAsk.site} has no reply left.`);
    }

    return {
      provider: sideAsk.site,
      reply,
      conversationUrl: scriptedSite.conversationUrl,
    };
  }

  return { sentAsks, askRelaySide };
}

function createPlan(roundLimit: number): RelayPlan {
  return {
    topic: "Tabs or spaces?",
    opener: { site: "chatgpt", label: "ChatGPT", firstTarget: {} },
    answerer: { site: "claude", label: "Claude", firstTarget: {} },
    roundLimit,
  };
}

async function runScriptedRelay(
  plan: RelayPlan,
  chatgptReplies: string[],
  claudeReplies: string[],
) {
  const browser = createScriptedBrowser({
    chatgpt: {
      replies: chatgptReplies,
      conversationUrl: "https://chatgpt.com/c/gpt-chat",
    },
    claude: {
      replies: claudeReplies,
      conversationUrl: "https://claude.ai/chat/claude-chat",
    },
  });
  const messages: RelayMessage[] = [];
  const ending = await relayConversation(
    plan,
    browser.askRelaySide,
    async function keepMessage(message) {
      messages.push(message);
    },
  );

  return { ending, messages, sentAsks: browser.sentAsks };
}

describe("relayConversation", () => {
  test("sends each reply to the other side, each in its own chat", async () => {
    const { ending, sentAsks } = await runScriptedRelay(
      createPlan(2),
      ["Tabs.", "Spaces win on width."],
      ["Spaces.", "Fair, but tabs are flexible."],
    );

    expect(sentAsks).toEqual([
      {
        site: "chatgpt",
        prompt: createOpeningPrompt("Tabs or spaces?"),
        conversationId: null,
        target: {},
      },
      {
        site: "claude",
        prompt: createAnsweringPrompt("Tabs or spaces?", "Tabs."),
        conversationId: null,
        target: {},
      },
      {
        site: "chatgpt",
        prompt: "Spaces.",
        conversationId: "gpt-chat",
        target: {},
      },
      {
        site: "claude",
        prompt: "Spaces win on width.",
        conversationId: "claude-chat",
        target: {},
      },
    ]);
    expect(ending).toEqual({
      stopReason: "round-limit",
      rounds: 2,
      chats: [
        {
          provider: "chatgpt",
          conversationUrl: "https://chatgpt.com/c/gpt-chat",
        },
        {
          provider: "claude",
          conversationUrl: "https://claude.ai/chat/claude-chat",
        },
      ],
    });
  });

  test("stops when both sides say AGREED one after the other", async () => {
    const { ending, messages } = await runScriptedRelay(
      createPlan(10),
      ["Tabs.", "We agree spaces.\nAGREED", "never sent"],
      ["Spaces.", "Spaces it is.\n**AGREED**"],
    );

    expect(ending.stopReason).toBe("agreed");
    expect(ending.rounds).toBe(2);
    expect(messages).toHaveLength(4);
  });

  test("counts agreement that spans two rounds", async () => {
    const { ending } = await runScriptedRelay(
      createPlan(10),
      ["Tabs.", "Not yet.", "Fine.\nAGREED"],
      ["Spaces.", "Spaces.\nAGREED"],
    );

    expect(ending.stopReason).toBe("agreed");
    expect(ending.rounds).toBe(3);
  });

  test("does not count AGREED in the opening round", async () => {
    const { ending, messages } = await runScriptedRelay(
      createPlan(2),
      ["AGREED", "AGREED"],
      ["AGREED", "Still spaces."],
    );

    expect(ending.stopReason).toBe("round-limit");
    expect(messages).toHaveLength(4);
  });

  test("keeps going when only one side agrees", async () => {
    const { ending } = await runScriptedRelay(
      createPlan(3),
      ["Tabs.", "Spaces.\nAGREED", "Spaces.\nAGREED"],
      ["Spaces.", "Not so fast.", "Still not."],
    );

    expect(ending.stopReason).toBe("round-limit");
    expect(ending.rounds).toBe(3);
  });

  test("a limit of one round sends only the opening messages", async () => {
    const { ending, sentAsks } = await runScriptedRelay(
      createPlan(1),
      ["Tabs."],
      ["Spaces."],
    );

    expect(ending.stopReason).toBe("round-limit");
    expect(sentAsks).toHaveLength(2);
  });

  test("a failure names the site and round and keeps earlier messages", async () => {
    const { ending, messages } = await runScriptedRelay(
      createPlan(5),
      ["Tabs.", "Spaces?"],
      ["Spaces."],
    );

    expect(ending.stopReason).toBe("failed");
    expect(ending.error).toBe(
      "Claude failed in round 2: claude has no reply left.",
    );
    expect(messages).toHaveLength(3);
  });

  test("fails on an empty reply", async () => {
    const { ending } = await runScriptedRelay(createPlan(5), ["  "], []);

    expect(ending.stopReason).toBe("failed");
    expect(ending.error).toBe(
      "ChatGPT failed in round 1: the reply was empty.",
    );
  });

  test("fails when the reply page has no chat id", async () => {
    const browser = createScriptedBrowser({
      chatgpt: { replies: ["Tabs."], conversationUrl: "https://chatgpt.com/" },
    });
    const ending = await relayConversation(
      createPlan(5),
      browser.askRelaySide,
      async function keepMessage() {},
    );

    expect(ending.stopReason).toBe("failed");
    expect(ending.error).toContain("no chat id in https://chatgpt.com/");
  });

  test("fails when a later reply comes from another chat", async () => {
    const browser = createScriptedBrowser({
      chatgpt: {
        replies: ["Tabs.", "Spaces."],
        conversationUrl: "https://chatgpt.com/c/one",
      },
      claude: {
        replies: ["Spaces."],
        conversationUrl: "https://claude.ai/chat/two",
      },
    });
    const replyUrls = [
      "https://chatgpt.com/c/one",
      "https://claude.ai/chat/two",
      "https://chatgpt.com/c/three",
    ];

    async function askFromMovingTab(sideAsk: SideAsk): Promise<ChatReply> {
      const chatReply = await browser.askRelaySide(sideAsk);

      return { ...chatReply, conversationUrl: replyUrls.shift() ?? "" };
    }

    const ending = await relayConversation(
      createPlan(5),
      askFromMovingTab,
      async function keepMessage() {},
    );

    expect(ending.stopReason).toBe("failed");
    expect(ending.error).toBe(
      "ChatGPT failed in round 2: the reply came from another chat (https://chatgpt.com/c/three).",
    );
  });

  test("accepts a later reply whose address names the same chat another way", async () => {
    const replyUrls = [
      "https://chatgpt.com/c/one",
      "https://www.perplexity.ai/search/two",
      "https://chatgpt.com/c/one",
      "https://www.perplexity.ai/session/two",
    ];
    const replies = ["Tabs.", "Spaces.", "Tabs again.", "Spaces again."];

    async function askFromPerplexity(sideAsk: SideAsk): Promise<ChatReply> {
      return {
        provider: sideAsk.site,
        reply: replies.shift() ?? "",
        conversationUrl: replyUrls.shift() ?? "",
      };
    }

    const plan = createPlan(2);

    plan.answerer = {
      site: "perplexity",
      label: "Perplexity",
      firstTarget: {},
    };

    const ending = await relayConversation(
      plan,
      askFromPerplexity,
      async function keepMessage() {},
    );

    expect(ending.stopReason).toBe("round-limit");
  });

  test("sends the model and reasoning only with each side's first message", async () => {
    const plan = createPlan(2);

    plan.opener.firstTarget = { reasoning: "Light" };
    plan.answerer.firstTarget = { model: "Haiku" };

    const { sentAsks } = await runScriptedRelay(plan, ["a", "b"], ["c", "d"]);
    const targets = sentAsks.map(function getTarget(sideAsk) {
      return sideAsk.target;
    });

    expect(targets).toEqual([
      { reasoning: "Light" },
      { model: "Haiku" },
      {},
      {},
    ]);
  });
});

describe("isAgreementReply", () => {
  test.each([
    "We agree on spaces.\nAGREED",
    "We agree.\n\n**AGREED**",
    "We agree.\nAGREED.",
    "We agree.\nAGREED\n\nWant me to write a style guide?",
    "We agree.\nAGREED\nSources\n1. example.com",
  ])("counts %j", (reply) => {
    expect(isAgreementReply(reply)).toBe(true);
  });

  test.each([
    "Not AGREED yet.",
    "You wrote:\n> AGREED",
    "We are AGREED on most points, but not the last.",
    "Agreed.",
    "AGREED\none\ntwo\nthree",
    "",
  ])("does not count %j", (reply) => {
    expect(isAgreementReply(reply)).toBe(false);
  });
});

describe("findRelayConversationId", () => {
  test.each<[SiteId, string, string]>([
    ["chatgpt", "https://chatgpt.com/c/abc?model=gpt", "abc"],
    ["claude", "https://claude.ai/chat/abc", "abc"],
    ["gemini", "https://gemini.google.com/app/abc", "abc"],
    ["grok", "https://grok.com/c/abc", "abc"],
    ["perplexity", "https://www.perplexity.ai/session/abc", "abc"],
    ["perplexity", "https://www.perplexity.ai/search/abc", "abc"],
    ["deepseek", "https://chat.deepseek.com/a/chat/s/abc", "abc"],
    ["duck", "https://duck.ai/chat?chatID=abc", "abc"],
    ["arena", "https://lmarena.ai/c/abc", "abc"],
  ])("finds the %s chat id in %s", (site, conversationUrl, conversationId) => {
    expect(findRelayConversationId(site, conversationUrl)).toBe(conversationId);
  });

  test.each<[SiteId, string]>([
    ["chatgpt", "https://chatgpt.com/"],
    ["claude", "https://claude.ai/new"],
    ["gemini", "https://gemini.google.com/app"],
    ["duck", "https://duck.ai/chat"],
  ])("finds no %s chat id on the home page %s", (site, conversationUrl) => {
    expect(findRelayConversationId(site, conversationUrl)).toBeUndefined();
  });
});

describe("relay settings", () => {
  test("refuses two sides on one site", () => {
    const plan = createPlan(2);

    plan.answerer = { site: "chatgpt", label: "ChatGPT", firstTarget: {} };

    expect(() => refuseOneSiteRelay(plan)).toThrow(
      "relay needs two different sites. Both sides are ChatGPT.",
    );
  });

  test("takes a round limit from 1 to 50, 10 when none is given", () => {
    expect(readRoundLimit(undefined)).toBe(10);
    expect(readRoundLimit("1")).toBe(1);
    expect(readRoundLimit("50")).toBe(50);

    for (const typedLimit of ["0", "51", "2.5", "many"]) {
      expect(() => readRoundLimit(typedLimit)).toThrow(
        "--turns takes a whole number from 1 to 50.",
      );
    }
  });

  test("refuses reasoning on a site that has none", () => {
    expect(() => createRelaySide("gemini", undefined, "Low")).toThrow(
      "Gemini ask does not take --reasoning.",
    );
  });

  test("keeps the model and reasoning for the first message", () => {
    expect(createRelaySide("claude", "Haiku", "Low")).toEqual({
      site: "claude",
      label: "Claude",
      firstTarget: { model: "Haiku", reasoning: "Low" },
    });
  });
});

describe("runRelay", () => {
  const askRequest = vi.mocked(askBackgroundChrome);
  const chatBySite = new Map<string, { site: SiteId; conversationUrl: string }>(
    [
      [
        "chatgpt",
        { site: "chatgpt", conversationUrl: "https://chatgpt.com/c/gpt-chat" },
      ],
      [
        "claude",
        {
          site: "claude",
          conversationUrl: "https://claude.ai/chat/claude-chat",
        },
      ],
    ],
  );
  let transcriptFolder: string;
  let exitCodeBefore: typeof process.exitCode;

  beforeEach(async () => {
    transcriptFolder = await mkdtemp(join(tmpdir(), "bridge-relay-"));
    exitCodeBefore = process.exitCode;
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    askRequest.mockReset();
    process.exitCode = exitCodeBefore;
    await rm(transcriptFolder, { recursive: true, force: true });
  });

  function createRelayFlags(): CliOptionValues {
    return { asJson: false, startNew: false, to: "claude" };
  }

  // Each site answers from its own list, from one fixed chat address.
  function answerFromScript(repliesBySite: Map<string, string[]>) {
    return async function answerAsScripted(
      _request: Parameters<typeof askBackgroundChrome>[0],
      _listener: Parameters<typeof askBackgroundChrome>[1],
      provider: Parameters<typeof askBackgroundChrome>[2],
    ) {
      const siteName = provider ?? "none";
      const reply = repliesBySite.get(siteName)?.shift();
      const siteChat = chatBySite.get(siteName);

      if (reply == null || siteChat == null) {
        throw new Error(`${siteName} is not signed in.`);
      }

      return {
        reply: {
          provider: siteChat.site,
          reply,
          conversationUrl: siteChat.conversationUrl,
        },
        startedProcess: false,
      };
    };
  }

  async function readSavedTranscript(transcriptPath: string) {
    try {
      return await readFile(transcriptPath, "utf8");
    } catch {
      return null;
    }
  }

  test("starts a new chat on each side with its own settings, continues it, and saves after every reply", async () => {
    const transcriptPath = join(transcriptFolder, "talk.md");
    const savedRoundsBeforeEachAsk: number[] = [];
    const answerAsScripted = answerFromScript(
      new Map([
        ["chatgpt", ["Tabs.\u001b[2J", "Still tabs."]],
        ["claude", ["Spaces.", "Still spaces."]],
      ]),
    );
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});

    askRequest.mockImplementation(async (request, listener, provider) => {
      const savedTranscript = await readSavedTranscript(transcriptPath);
      let savedRounds = 0;

      if (savedTranscript != null) {
        savedRounds = savedTranscript.split("## Round ").length - 1;
      }

      savedRoundsBeforeEachAsk.push(savedRounds);

      return answerAsScripted(request, listener, provider);
    });

    await runRelay(
      {
        ...createRelayFlags(),
        turns: "2",
        out: transcriptPath,
        fromReasoning: "Light",
        toModel: "Haiku",
      },
      ["Tabs or spaces?"],
    );

    const sentAsks = askRequest.mock.calls.map(function getSentAsk(call) {
      const [request, , provider] = call;

      return {
        provider,
        startNew: request.limits.startNew,
        conversationId: request.limits.conversationId,
        target: request.target,
      };
    });

    expect(sentAsks).toEqual([
      { provider: "chatgpt", startNew: true, target: { reasoning: "Light" } },
      { provider: "claude", startNew: true, target: { model: "Haiku" } },
      {
        provider: "chatgpt",
        startNew: false,
        conversationId: "gpt-chat",
        target: {},
      },
      {
        provider: "claude",
        startNew: false,
        conversationId: "claude-chat",
        target: {},
      },
    ]);
    expect(savedRoundsBeforeEachAsk).toEqual([0, 1, 2, 3]);

    const savedTranscript = await readFile(transcriptPath, "utf8");

    expect(savedTranscript).toContain("## Round 2: Claude\n\nStill spaces.");
    expect(savedTranscript).toContain(
      "Stopped at the round limit (2) without agreement.",
    );
    expect(savedTranscript).not.toContain("\u001b");
    expect(JSON.parse(String(printed.mock.calls[0]?.[0]))).toMatchObject({
      stopReason: "round-limit",
      rounds: 2,
      file: transcriptPath,
    });
    expect(process.exitCode).toBe(exitCodeBefore);
  });

  test("prints the talk and blames the transcript, not the site, when it cannot be saved", async () => {
    const printedParts: string[] = [];
    const answerAsScripted = answerFromScript(
      new Map([
        ["chatgpt", ["Tabs."]],
        ["claude", ["Spaces."]],
      ]),
    );

    vi.spyOn(process.stdout, "write").mockImplementation((printedPart) => {
      printedParts.push(String(printedPart));

      return true;
    });
    askRequest.mockImplementation(async (request, listener, provider) => {
      if (provider == "claude") {
        await rm(transcriptFolder, { recursive: true });
      }

      return answerAsScripted(request, listener, provider);
    });

    await runRelay(
      { ...createRelayFlags(), out: join(transcriptFolder, "talk.md") },
      ["Tabs or spaces?"],
    );

    const printedTalk = printedParts.join("");

    expect(printedTalk).toContain("## Round 1: Chatgpt\n\nTabs.");
    expect(printedTalk).toContain("## Round 1: Claude\n\nSpaces.");
    expect(printedTalk).toContain(
      "Stopped in round 1 because the transcript could not be saved.",
    );
    expect(printedTalk).not.toContain("Claude failed");
    expect(askRequest).toHaveBeenCalledTimes(2);
    expect(process.exitCode).toBe(1);
  });

  test("prints the talk and how it ended when the last save fails", async () => {
    const printedParts: string[] = [];
    const answerAsScripted = answerFromScript(
      new Map([["chatgpt", ["Tabs."]]]),
    );

    vi.spyOn(process.stdout, "write").mockImplementation((printedPart) => {
      printedParts.push(String(printedPart));

      return true;
    });
    askRequest.mockImplementation(async (request, listener, provider) => {
      if (provider == "claude") {
        await rm(transcriptFolder, { recursive: true });
      }

      return answerAsScripted(request, listener, provider);
    });

    await expect(
      runRelay(
        { ...createRelayFlags(), out: join(transcriptFolder, "talk.md") },
        ["Tabs or spaces?"],
      ),
    ).rejects.toThrow("The transcript could not be saved");

    const printedTalk = printedParts.join("");

    expect(printedTalk).toContain("## Round 1: Chatgpt\n\nTabs.");
    expect(printedTalk).toContain(
      "Error: Claude failed in round 1: claude is not signed in.",
    );
  });

  test("prints the talk without terminal controls and exits 1 when a side fails", async () => {
    const printedParts: string[] = [];

    vi.spyOn(process.stdout, "write").mockImplementation((printedPart) => {
      printedParts.push(String(printedPart));

      return true;
    });
    askRequest.mockImplementation(
      answerFromScript(
        new Map([["chatgpt", ["Tabs.\u202e\u001b]0;title\u0007"]]]),
      ),
    );

    await runRelay(createRelayFlags(), ["Tabs or spaces?"]);

    const printedTalk = printedParts.join("");

    expect(printedTalk).toContain("\n\nTabs.]0;title\n\n## Ended");
    expect(printedTalk).toContain(
      "Error: Claude failed in round 1: claude is not signed in.",
    );
    expect(printedTalk).not.toContain("\u001b");
    expect(printedTalk).not.toContain("\u0007");
    expect(printedTalk).not.toContain("\u202e");
    expect(process.exitCode).toBe(1);
  });
});
