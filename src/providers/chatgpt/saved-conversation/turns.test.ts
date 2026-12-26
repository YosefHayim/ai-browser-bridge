// Checks how ChatGPT's saved copy of a chat becomes turns, and the one request that reads it.

import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatGptHttp } from "@/providers/chatgpt/chatgpt-api.ts";
import type { PageTurn } from "@/providers/chatgpt/chatgpt-page-thread.ts";
import { getSavedAnswerProgress } from "./answer-progress.ts";
import {
  findSavedConversationId,
  listVisiblePromptIds,
} from "./find-by-prompt.ts";
import { findNewestReply } from "./newest-reply.ts";
import { getSavedThread, parseSavedTurns, requireLastAnswer } from "./turns.ts";

interface SavedMessage {
  id?: string;
  role: string;
  parts: string[];
  contentType?: string;
  status?: string;
  recipient?: string;
  channel?: string;
  hidden?: boolean;
  endTurn?: unknown;
  // Image pointers that follow the words, as ChatGPT saves a made or attached image.
  imageCount?: number;
}

describe("parseSavedTurns", () => {
  test("joins a long answer that ChatGPT saved in two parts", () => {
    const savedChat = createSavedChat([
      { role: "system", parts: [""] },
      { role: "user", parts: ["Write the report"] },
      { role: "assistant", parts: ["# Report\n\n- first"] },
      { role: "assistant", parts: ["- second"] },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Write the report" },
      {
        speaker: "ChatGPT",
        text: "# Report\n\n- first\n\n- second",
        status: "done",
      },
    ]);
  });

  test("leaves out the hidden copy of an answer's second half", () => {
    // The shape of a real long research answer: the page shows only the first.
    const savedChat = createSavedChat([
      { role: "user", parts: ["Write the report"] },
      {
        role: "assistant",
        parts: ["# Report\n\n## Part one\n\n## Part two"],
        channel: "final",
        endTurn: true,
      },
      {
        role: "assistant",
        parts: ["## Part two"],
        channel: "final",
        endTurn: true,
        hidden: true,
      },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Write the report" },
      {
        speaker: "ChatGPT",
        text: "# Report\n\n## Part one\n\n## Part two",
        status: "done",
      },
    ]);
  });

  test("lets a hidden message still being written keep the answer replying", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Write the report"] },
      { role: "assistant", parts: ["# Report"], endTurn: true },
      {
        role: "assistant",
        parts: ["thinking more"],
        status: "in_progress",
        hidden: true,
      },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Write the report" },
      { speaker: "ChatGPT", text: "# Report", status: "replying" },
    ]);
  });

  test("shows a reply that so far has only a hidden step as replying", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Research this"] },
      {
        role: "assistant",
        parts: ["planning"],
        status: "in_progress",
        hidden: true,
      },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Research this" },
      { speaker: "ChatGPT", text: "", status: "replying" },
    ]);
  });

  test("leaves out tool calls, tool output, thinking, and commentary", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Search the web"] },
      { role: "assistant", parts: ["search(harbor)"], recipient: "web.run" },
      { role: "tool", parts: ["page words"] },
      { role: "assistant", parts: ["Thinking"], contentType: "thoughts" },
      { role: "assistant", parts: ["Looking now"], channel: "commentary" },
      {
        role: "assistant",
        parts: ["The harbor opens at 9."],
        recipient: "all",
      },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Search the web" },
      { speaker: "ChatGPT", text: "The harbor opens at 9.", status: "done" },
    ]);
  });

  test("skips a hidden prompt and an answer that was only tool work", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["hidden setup"], hidden: true },
      { role: "user", parts: ["Hello"] },
      { role: "tool", parts: ["done"] },
      { role: "user", parts: ["Again"] },
      { role: "assistant", parts: ["Hi"] },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Hello" },
      { speaker: "You", text: "Again" },
      { speaker: "ChatGPT", text: "Hi", status: "done" },
    ]);
  });

  test("keeps a finished answer that is only images and names them", () => {
    // The shape of a finished ChatGPT image answer: the picture comes from the
    // image tool, and the closing assistant message has no words.
    const savedChat = createSavedChat([
      { role: "user", parts: ["Draw a harbor"], imageCount: 1 },
      {
        role: "tool",
        parts: [],
        contentType: "multimodal_text",
        imageCount: 2,
      },
      { role: "assistant", parts: [""], endTurn: true },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Draw a harbor" },
      { speaker: "ChatGPT", text: "[2 images]", status: "done" },
    ]);
    expect(requireLastAnswer(parseSavedTurns(savedChat), "ChatGPT").text).toBe(
      "[2 images]",
    );
  });

  test("keeps the words of an answer that also has an image", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Draw a harbor"] },
      {
        role: "tool",
        parts: [],
        contentType: "multimodal_text",
        imageCount: 1,
      },
      { role: "assistant", parts: ["Here is the harbor."], endTurn: true },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Draw a harbor" },
      { speaker: "ChatGPT", text: "Here is the harbor.", status: "done" },
    ]);
  });

  test("marks an answer still being written as replying", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Research this"] },
      { role: "assistant", parts: [""], status: "in_progress" },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Research this" },
      { speaker: "ChatGPT", text: "", status: "replying" },
    ]);
  });

  test("marks an answer done when an older tool call was left in progress", () => {
    // The shape of a real finished research answer.
    const savedChat = createSavedChat([
      { role: "user", parts: ["Research this"] },
      { role: "assistant", parts: ["Looking"], channel: "commentary" },
      {
        role: "assistant",
        parts: ["search"],
        recipient: "web.run",
        status: "in_progress",
      },
      { role: "tool", parts: ["pages"] },
      { role: "assistant", parts: ["# Part one"], endTurn: true },
      { role: "assistant", parts: ["## Part two"], endTurn: true },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Research this" },
      {
        speaker: "ChatGPT",
        text: "# Part one\n\n## Part two",
        status: "done",
      },
    ]);
  });

  test("marks an answer that ends on a tool call as replying", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Research this"] },
      { role: "assistant", parts: ["search"], recipient: "web.run" },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "Research this" },
      { speaker: "ChatGPT", text: "", status: "replying" },
    ]);
  });

  test.each<[string, SavedMessage]>([
    ["tool output", { role: "tool", parts: ["pages"] }],
    [
      "thinking",
      { role: "assistant", parts: ["Hmm"], contentType: "thoughts" },
    ],
    [
      "a reasoning recap",
      { role: "assistant", parts: ["Thought"], contentType: "reasoning_recap" },
    ],
    [
      "commentary",
      { role: "assistant", parts: ["Looking"], channel: "commentary" },
    ],
    [
      "words that promise more",
      { role: "assistant", parts: ["First part"], endTurn: false },
    ],
  ])("marks an answer that ends on %s as replying", (_label, newestMessage) => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Research this"] },
      newestMessage,
    ]);

    expect(parseSavedTurns(savedChat).at(-1)?.status).toBe("replying");
  });

  test("marks an answer done when ChatGPT ended its turn on a tool step", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Draw a harbor"] },
      { role: "assistant", parts: ["Here it is"] },
      { role: "tool", parts: ["image"], endTurn: true },
    ]);

    expect(parseSavedTurns(savedChat).at(-1)).toEqual({
      speaker: "ChatGPT",
      text: "Here it is",
      status: "done",
    });
  });

  test("reads only a real true as the end of a turn", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Research this"] },
      { role: "tool", parts: ["pages"], endTurn: "true" },
    ]);

    expect(parseSavedTurns(savedChat).at(-1)?.status).toBe("replying");
  });

  test("ends an earlier answer when a newer prompt follows it", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["First"] },
      { role: "assistant", parts: ["One"] },
      { role: "tool", parts: ["pages"] },
      { role: "user", parts: ["Second"] },
      { role: "assistant", parts: ["Two"] },
    ]);

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "First" },
      { speaker: "ChatGPT", text: "One", status: "done" },
      { speaker: "You", text: "Second" },
      { speaker: "ChatGPT", text: "Two", status: "done" },
    ]);
  });

  test("reads only the branch that ends at current_node", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["First"] },
      { role: "assistant", parts: ["One"] },
    ]);

    Reflect.set(savedChat["mapping"] as object, "other", {
      parent: "node-0",
      message: createMessage({ role: "assistant", parts: ["Old branch"] }),
    });

    expect(parseSavedTurns(savedChat)).toEqual([
      { speaker: "You", text: "First" },
      { speaker: "ChatGPT", text: "One", status: "done" },
    ]);
  });

  test("throws when the messages loop back", () => {
    const savedChat = {
      current_node: "a",
      mapping: { a: { parent: "b" }, b: { parent: "a" } },
    };

    expect(() => parseSavedTurns(savedChat)).toThrow(
      "ChatGPT chat messages loop back.",
    );
  });

  test("throws when the saved copy has no message tree", () => {
    expect(() => parseSavedTurns({ mapping: {} })).toThrow(
      "ChatGPT chat did not include messages.",
    );
  });

  test("throws when a parent points to a missing message", () => {
    const savedChat = { current_node: "a", mapping: { a: { parent: "gone" } } };

    expect(() => parseSavedTurns(savedChat)).toThrow(
      "ChatGPT chat points to a missing message.",
    );
  });

  test("does not read inherited names as messages", () => {
    const savedChat = { current_node: "toString", mapping: {} };

    expect(() => parseSavedTurns(savedChat)).toThrow(
      "ChatGPT chat points to a missing message.",
    );
  });
});

describe("findNewestReply", () => {
  test("joins every answer part after the newest prompt", () => {
    const savedChat = createSavedChat([
      { role: "system", parts: [""] },
      { role: "user", parts: ["Old question"] },
      { role: "assistant", parts: ["Old answer"] },
      { role: "user", parts: ["New question"] },
      { role: "assistant", parts: ["First part"] },
      { role: "assistant", parts: ["Second part"] },
    ]);

    expect(findNewestReply(savedChat)).toEqual({
      kind: "done",
      prompt: "New question",
      answer: "First part\n\nSecond part",
    });
  });

  test("waits while the newest answer is still coming or not there yet", () => {
    const comingChat = createSavedChat([
      { role: "user", parts: ["New question"] },
      { role: "assistant", parts: ["Half an"], status: "in_progress" },
    ]);
    const unansweredChat = createSavedChat([
      { role: "user", parts: ["Old question"] },
      { role: "assistant", parts: ["Old answer"] },
      { role: "user", parts: ["New question"] },
    ]);

    expect(findNewestReply(comingChat)).toEqual({
      kind: "waiting",
      prompt: "New question",
    });
    expect(findNewestReply(unansweredChat)).toEqual({
      kind: "waiting",
      prompt: "New question",
    });
  });

  test("names the images of a finished answer that has no words", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Draw a harbor"] },
      {
        role: "tool",
        parts: [],
        contentType: "multimodal_text",
        imageCount: 1,
      },
      { role: "assistant", parts: [""], endTurn: true },
    ]);

    expect(findNewestReply(savedChat)).toEqual({
      kind: "done",
      prompt: "Draw a harbor",
      answer: "[1 image]",
    });
  });

  test("skips a hidden prompt and refuses a chat with no prompt", () => {
    const savedChat = createSavedChat([
      { role: "user", parts: ["Shown question"] },
      { role: "user", parts: ["Hidden setup"], hidden: true },
      { role: "assistant", parts: ["Answer"] },
    ]);

    expect(findNewestReply(savedChat)).toEqual({
      kind: "done",
      prompt: "Shown question",
      answer: "Answer",
    });
    expect(
      findNewestReply(createSavedChat([{ role: "system", parts: [""] }])),
    ).toEqual({ kind: "no-prompt" });
  });
});

describe("listVisiblePromptIds", () => {
  test("lists the shown prompts on the current branch, oldest first", () => {
    const savedChat = createSavedChat([
      { id: "system-1", role: "system", parts: [""] },
      { id: "prompt-1", role: "user", parts: ["First"] },
      { id: "answer-1", role: "assistant", parts: ["One"] },
      { id: "hidden-1", role: "user", parts: ["Setup"], hidden: true },
      { id: "prompt-2", role: "user", parts: ["Second"] },
    ]);

    expect(listVisiblePromptIds(savedChat)).toEqual(["prompt-1", "prompt-2"]);
  });
});

describe("requireLastAnswer", () => {
  test("returns the newest answer", () => {
    const lastAnswer = requireLastAnswer(
      [
        { speaker: "You", text: "Hi" },
        { speaker: "ChatGPT", text: "Hello", status: "done" },
      ],
      "ChatGPT",
    );

    expect(lastAnswer).toEqual({
      speaker: "ChatGPT",
      text: "Hello",
      status: "done",
    });
  });

  test("returns the newest answer of another site", () => {
    const lastAnswer = requireLastAnswer(
      [
        { speaker: "You", text: "Hi" },
        { speaker: "Claude", text: "Hello\n\n- one" },
      ],
      "Claude",
    );

    expect(lastAnswer.text).toBe("Hello\n\n- one");
  });

  test("names the site when its last prompt has no answer yet", () => {
    expect(() =>
      requireLastAnswer([{ speaker: "You", text: "Hi" }], "Claude"),
    ).toThrow("Claude has not answered the last prompt yet.");
  });

  test("throws when the last prompt has no answer yet", () => {
    expect(() =>
      requireLastAnswer([{ speaker: "You", text: "Hi" }], "ChatGPT"),
    ).toThrow("ChatGPT has not answered the last prompt yet.");
    expect(() => requireLastAnswer([], "ChatGPT")).toThrow(
      "ChatGPT has not answered the last prompt yet.",
    );
  });

  test("throws the page error when the last answer failed", () => {
    const failedTurns: PageTurn[] = [
      { speaker: "You", text: "Hi" },
      {
        speaker: "ChatGPT",
        text: "Hel",
        status: "failed",
        error: "No response from ChatGPT.",
      },
    ];

    expect(() => requireLastAnswer(failedTurns, "ChatGPT")).toThrow(
      "ChatGPT failed to reply: No response from ChatGPT.",
    );
  });
});

describe("getSavedThread", () => {
  test("reads the open conversation with one request", async () => {
    const page = createSavedChatTab("https://chatgpt.com/c/chat-1", [
      {
        status: 200,
        bodyText: JSON.stringify(
          createSavedChat([
            { role: "user", parts: ["Hi"] },
            { role: "assistant", parts: ["Hello"] },
          ]),
        ),
      },
    ]);

    const turns = await getSavedThread(page, "chat-1", null);

    expect(turns).toEqual([
      { speaker: "You", text: "Hi" },
      { speaker: "ChatGPT", text: "Hello", status: "done" },
    ]);
    expect(page.asked).toEqual(["GET /backend-api/conversation/chat-1"]);
  });

  test("adds the error the open tab shows to the last answer", async () => {
    const page = createSavedChatTab(
      "https://chatgpt.com/c/chat-1",
      [
        {
          status: 200,
          bodyText: JSON.stringify(
            createSavedChat([
              { role: "user", parts: ["Hi"] },
              { role: "assistant", parts: [""], status: "in_progress" },
            ]),
          ),
        },
      ],
      "No response from ChatGPT. Check your connection.",
    );

    const turns = await getSavedThread(page, "chat-1", page);

    expect(turns.at(-1)).toMatchObject({
      speaker: "ChatGPT",
      status: "failed",
      error: "No response from ChatGPT. Check your connection.",
    });
  });

  test("does not read an error when no tab shows the chat", async () => {
    const page = createSavedChatTab(
      "https://chatgpt.com/c/chat-2",
      [
        {
          status: 200,
          bodyText: JSON.stringify(
            createSavedChat([
              { role: "user", parts: ["Hi"] },
              { role: "assistant", parts: ["Hello"] },
            ]),
          ),
        },
      ],
      "No response from ChatGPT. Check your connection.",
    );

    const turns = await getSavedThread(page, "chat-1", null);

    expect(turns.at(-1)).toEqual({
      speaker: "ChatGPT",
      text: "Hello",
      status: "done",
    });
  });

  test("reads the conversation named by its id", async () => {
    const conversationId = "6b170fb5-1111-4222-8333-944455556666";
    const page = createSavedChatTab("https://chatgpt.com/", [
      { status: 200, bodyText: JSON.stringify(createSavedChat([])) },
    ]);

    await getSavedThread(page, conversationId, null);

    expect(page.asked).toEqual([
      `GET /backend-api/conversation/${conversationId}`,
    ]);
  });

  test("gives a clear error when ChatGPT rate-limits the read", async () => {
    const page = createSavedChatTab("https://chatgpt.com/c/chat-1", [
      { status: 429, bodyText: "" },
    ]);

    await expect(getSavedThread(page, "chat-1", null)).rejects.toThrow(
      "ChatGPT rate-limited the chat thread (HTTP 429).",
    );
  });
});

describe("findSavedConversationId", () => {
  test("uses the conversation open on the page", async () => {
    const page = createSavedChatTab("https://chatgpt.com/c/chat-1", []);

    expect(await findSavedConversationId(page, undefined)).toBe("chat-1");
  });

  test("keeps an unsaved chat's id as typed", async () => {
    const conversationId = "local-chatgpt:6b170fb5-1111-4222-8333-944455556666";
    const page = createSavedChatTab("https://chatgpt.com/", []);

    expect(await findSavedConversationId(page, ` ${conversationId} `)).toBe(
      conversationId,
    );
    expect(page.asked).toEqual([]);
  });

  test.each([
    "6b170fb5-1111-4222-8333-944455556666",
    "https://chatgpt.com/c/6b170fb5-1111-4222-8333-944455556666",
  ])("uses %s without reading the chat list", async (askedChat) => {
    const page = createIdleTab({
      async evaluate() {
        throw new Error("The chat list was read.");
      },
    });

    expect(await findSavedConversationId(page, askedChat)).toBe(
      "6b170fb5-1111-4222-8333-944455556666",
    );
  });

  test("finds a title in a chat list that is drawn a moment later", async () => {
    let listChecks = 0;
    const page = createIdleTab({
      async count() {
        listChecks += 1;

        if (listChecks < 3) {
          return 0;
        }

        return 1;
      },
      async evaluate() {
        if (listChecks < 3) {
          return [] as never;
        }

        return [{ id: "chat-1", title: "Bridge notes", href: "" }] as never;
      },
    });

    expect(await findSavedConversationId(page, "Bridge notes")).toBe("chat-1");
  });

  test("asks for a conversation when none is open", async () => {
    const page = createSavedChatTab("https://chatgpt.com/", []);

    await expect(findSavedConversationId(page, undefined)).rejects.toThrow(
      "Open a conversation or pass its id.",
    );
    expect(page.asked).toEqual([]);
  });
});

// Builds a saved chat whose messages form one branch, oldest first.
describe("getSavedAnswerProgress", () => {
  test("asks the saved copy of the chat the tab's path names", async () => {
    const page = createSavedChatTab("https://chatgpt.com/c/chat-1?model=gpt", [
      {
        status: 200,
        bodyText: JSON.stringify(
          createSavedChat([
            { role: "user", parts: ["Hi"] },
            { role: "assistant", parts: ["Hello"] },
          ]),
        ),
      },
    ]);

    await expect(getSavedAnswerProgress(page)).resolves.toBe("over");
    expect(page.asked).toEqual(["GET /backend-api/conversation/chat-1"]);
  });

  test("asks nothing for a chat id outside the path", async () => {
    const page = createSavedChatTab("https://chatgpt.com/?q=/c/chat-1", [
      {
        status: 200,
        bodyText: JSON.stringify(
          createSavedChat([
            { role: "user", parts: ["Hi"] },
            { role: "assistant", parts: ["Hello"] },
          ]),
        ),
      },
    ]);

    await expect(getSavedAnswerProgress(page)).resolves.toBe("unknown");
    expect(page.asked).toEqual([]);
  });
});

function createSavedChat(
  messages: readonly SavedMessage[],
): Record<string, unknown> {
  const mapping: Record<string, unknown> = {};
  let parentId: string | null = null;
  let nodeId = "root";

  mapping[nodeId] = { parent: null, message: null };
  parentId = nodeId;

  for (const [index, message] of messages.entries()) {
    nodeId = `node-${index}`;
    mapping[nodeId] = { parent: parentId, message: createMessage(message) };
    parentId = nodeId;
  }

  return { current_node: nodeId, mapping };
}

function createMessage(message: SavedMessage): Record<string, unknown> {
  const savedMessage: Record<string, unknown> = {
    author: { role: message.role },
    content: {
      content_type: message.contentType ?? "text",
      parts: listMessageParts(message),
    },
    status: message.status ?? "finished_successfully",
    recipient: message.recipient ?? "all",
    channel: message.channel ?? null,
    metadata: { is_visually_hidden_from_conversation: message.hidden ?? false },
  };
  // biome-ignore lint/plugin: a test can set end_turn to null
  const hasEndTurn = message.endTurn !== undefined;

  if (message.id != null) {
    savedMessage["id"] = message.id;
  }

  // Older chats have no end_turn at all, so it is left out unless a test sets it.
  if (hasEndTurn) {
    savedMessage["end_turn"] = message.endTurn;
  }

  return savedMessage;
}

function listMessageParts(message: SavedMessage): unknown[] {
  const parts: unknown[] = [...message.parts];
  const imageCount = message.imageCount ?? 0;

  for (let imageIndex = 0; imageIndex < imageCount; imageIndex += 1) {
    parts.push({
      content_type: "image_asset_pointer",
      asset_pointer: `sediment://file_${imageIndex}`,
    });
  }

  return parts;
}

// Answers each ChatGPT call with the next scripted reply and records what was asked.
// Any other page read gets the failed reply banner when one is given.
function createSavedChatTab(
  pageUrl: string,
  httpReplies: ChatGptHttp[],
  bannerMessage?: string,
): ChromeTab & { asked: string[] } {
  const asked: string[] = [];
  let httpIndex = 0;
  const tab = createIdleTab({
    url() {
      return pageUrl;
    },
    async evaluate(_browserFunction, argument) {
      const askedCall = describeAskedCall(argument);

      // The sidebar and banner reads have no API call; an empty sidebar is enough here.
      if (askedCall == null && bannerMessage != null) {
        return {
          message: bannerMessage,
          prompt: "Hi",
          hasAnswerAfterPrompt: false,
        } as never;
      }

      if (askedCall == null) {
        return [] as never;
      }

      asked.push(askedCall);

      const httpReply = httpReplies[httpIndex];

      httpIndex += 1;

      if (httpReply == null) {
        throw new Error("No scripted ChatGPT reply.");
      }

      return { kind: "answered", http: httpReply } as never;
    },
  });

  return Object.assign(tab, { asked });
}

function describeAskedCall(argument: unknown): string | undefined {
  if (typeof argument != "object" || argument == null) {
    return undefined;
  }

  const method = Reflect.get(argument, "method");
  const apiPath = Reflect.get(argument, "apiPath");
  const isApiCall = typeof method == "string" && typeof apiPath == "string";

  if (isApiCall == false) {
    return undefined;
  }

  return `${method} ${apiPath}`;
}
