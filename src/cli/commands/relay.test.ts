import { describe, expect, test } from "vitest";
import type { ChatReply } from "@/chat/ask-chatgpt.ts";
import type { SiteId } from "@/providers/sites/chat-site.ts";
import {
  createAnsweringPrompt,
  createOpeningPrompt,
  findRelayConversationId,
  isAgreementReply,
  pickRelaySide,
  pickRoundLimit,
  type RelayMessage,
  type RelayPlan,
  refuseOneSiteRelay,
  relayConversation,
  type SideAsk,
} from "./relay.ts";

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
    const targets = sentAsks.map(function pickTarget(sideAsk) {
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
    expect(pickRoundLimit(undefined)).toBe(10);
    expect(pickRoundLimit("1")).toBe(1);
    expect(pickRoundLimit("50")).toBe(50);

    for (const typedLimit of ["0", "51", "2.5", "many"]) {
      expect(() => pickRoundLimit(typedLimit)).toThrow(
        "--turns takes a whole number from 1 to 50.",
      );
    }
  });

  test("refuses reasoning on a site that has none", () => {
    expect(() => pickRelaySide("gemini", undefined, "Low")).toThrow(
      "Gemini ask does not take --reasoning.",
    );
  });

  test("keeps the model and reasoning for the first message", () => {
    expect(pickRelaySide("claude", "Haiku", "Low")).toEqual({
      site: "claude",
      label: "Claude",
      firstTarget: { model: "Haiku", reasoning: "Low" },
    });
  });
});
