// Checks conversation changes and history against scripted ChatGPT replies.

import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  archiveConversation,
  listLooseConversations,
  moveConversation,
  renameConversation,
  searchConversationHistory,
} from "./change-conversation.ts";
import type { ChatGptHttp } from "./chatgpt-api.ts";

describe("renameConversation", () => {
  test("patches the title and reads it back", async () => {
    const page = createChatGptReplyTab([
      { status: 200, bodyText: "{}" },
      {
        status: 200,
        bodyText: JSON.stringify({ title: "Harbor notes" }),
      },
    ]);

    await renameConversation(page, "chat-1", "Harbor notes");

    expect(page.asked).toEqual([
      'PATCH /backend-api/conversation/chat-1 {"title":"Harbor notes"}',
      "GET /backend-api/conversation/chat-1",
    ]);
  });

  test("throws when the conversation is missing", async () => {
    const page = createChatGptReplyTab([{ status: 404, bodyText: "" }]);

    await expect(
      renameConversation(page, "missing", "Harbor notes"),
    ).rejects.toThrow("No conversation missing.");
    expect(page.asked).toEqual([
      'PATCH /backend-api/conversation/missing {"title":"Harbor notes"}',
    ]);
  });
});

describe("archiveConversation", () => {
  test("patches the archive flag and reads it back", async () => {
    const page = createChatGptReplyTab([
      { status: 200, bodyText: "{}" },
      { status: 200, bodyText: JSON.stringify({ is_archived: true }) },
    ]);

    await archiveConversation(page, "chat-1");

    expect(page.asked).toEqual([
      'PATCH /backend-api/conversation/chat-1 {"is_archived":true}',
      "GET /backend-api/conversation/chat-1",
    ]);
  });

  test("throws when ChatGPT still shows the chat as active", async () => {
    const page = createChatGptReplyTab([
      { status: 200, bodyText: "{}" },
      { status: 200, bodyText: JSON.stringify({ is_archived: false }) },
    ]);

    await expect(archiveConversation(page, "chat-1")).rejects.toThrow(
      "ChatGPT did not confirm the archive of chat-1.",
    );
  });

  test("throws when the conversation is missing", async () => {
    const page = createChatGptReplyTab([{ status: 404, bodyText: "" }]);

    await expect(archiveConversation(page, "missing")).rejects.toThrow(
      "No conversation missing.",
    );
    expect(page.asked).toEqual([
      'PATCH /backend-api/conversation/missing {"is_archived":true}',
    ]);
  });
});

describe("moveConversation", () => {
  test("patches the conversation into the named project", async () => {
    const page = createChatGptReplyTab([
      createProjectSidebarReply("Bridge", "g-p-bridge"),
      { status: 200, bodyText: JSON.stringify({ title: "Notes" }) },
      { status: 200, bodyText: "{}" },
      {
        status: 200,
        bodyText: JSON.stringify({
          conversation_template_id: "g-p-bridge",
        }),
      },
    ]);

    await moveConversation(page, "chat-1", "Bridge");

    expect(page.asked).toEqual([
      "GET /backend-api/gizmos/snorlax/sidebar",
      "GET /backend-api/conversation/chat-1",
      'PATCH /backend-api/conversation/chat-1 {"gizmo_id":"g-p-bridge"}',
      "GET /backend-api/conversation/chat-1",
    ]);
  });

  test("throws when the project is missing", async () => {
    const page = createChatGptReplyTab([
      { status: 200, bodyText: JSON.stringify({ items: [] }) },
    ]);

    await expect(moveConversation(page, "chat-1", "Bridge")).rejects.toThrow(
      "No project Bridge.",
    );
    expect(page.asked).toEqual(["GET /backend-api/gizmos/snorlax/sidebar"]);
  });

  test("throws when the conversation is missing", async () => {
    const page = createChatGptReplyTab([
      createProjectSidebarReply("Bridge", "g-p-bridge"),
      { status: 404, bodyText: "" },
    ]);

    await expect(moveConversation(page, "missing", "Bridge")).rejects.toThrow(
      "No conversation missing.",
    );
    expect(page.asked.includes("PATCH /backend-api/conversation/missing")).toBe(
      false,
    );
  });
});

describe("listLooseConversations", () => {
  test("reads history and skips project conversations", async () => {
    const page = createChatGptReplyTab([
      createHistoryReply([
        { id: "loose-1", title: "Harbor notes" },
        { id: "filed-1", title: "Filed notes", templateId: "g-p-bridge" },
        { id: "loose-2", title: "Other gpt", templateId: "g-other" },
      ]),
    ]);
    const loose = await listLooseConversations(page);

    expect(page.asked).toEqual([
      "GET /backend-api/conversations?offset=0&limit=100&order=updated",
    ]);
    expect(loose).toEqual([
      {
        id: "loose-1",
        title: "Harbor notes",
        href: "https://chatgpt.com/c/loose-1",
      },
      {
        id: "loose-2",
        title: "Other gpt",
        href: "https://chatgpt.com/c/loose-2",
      },
    ]);
  });

  test("asks for the next history page when the first page is full", async () => {
    const page = createChatGptReplyTab([
      createFullHistoryReply(0),
      createHistoryReply([
        { id: "tail", title: "Tail notes" },
        { id: "filed-tail", title: "Filed tail", templateId: "g-p-desk" },
      ]),
    ]);
    const loose = await listLooseConversations(page);

    expect(page.asked).toEqual([
      "GET /backend-api/conversations?offset=0&limit=100&order=updated",
      "GET /backend-api/conversations?offset=100&limit=100&order=updated",
    ]);
    expect(loose).toHaveLength(101);
    expect(loose.at(-1)).toEqual({
      id: "tail",
      title: "Tail notes",
      href: "https://chatgpt.com/c/tail",
    });
  });
});

describe("searchConversationHistory", () => {
  test("searches that same history", async () => {
    const page = createChatGptReplyTab([
      createHistoryReply([
        { id: "loose-1", title: "Harbor notes" },
        { id: "filed-1", title: "Harbor plan", templateId: "g-p-bridge" },
        { id: "loose-2", title: "Daily notes" },
      ]),
    ]);
    const found = await searchConversationHistory(page, "harbor");

    expect(page.asked).toEqual([
      "GET /backend-api/conversations?offset=0&limit=100&order=updated",
    ]);
    expect(found).toEqual([
      {
        id: "loose-1",
        title: "Harbor notes",
        href: "https://chatgpt.com/c/loose-1",
      },
      {
        id: "filed-1",
        title: "Harbor plan",
        href: "https://chatgpt.com/c/filed-1",
      },
    ]);
  });

  test("does not ask the page for a blank query", async () => {
    const page = createChatGptReplyTab();
    const found = await searchConversationHistory(page, "   ");

    expect(found).toEqual([]);
    expect(page.asked).toEqual([]);
  });
});

// Answers each ChatGPT call with the next scripted reply and records what was asked.
function createChatGptReplyTab(
  httpReplies: ChatGptHttp[] = [],
): ChromeTab & { asked: string[] } {
  const asked: string[] = [];
  let httpIndex = 0;
  const tab = createIdleTab({
    async evaluate(_browserFunction, argument) {
      const askedCall = describeAskedCall(argument);

      if (askedCall == null) {
        throw new Error("Only ChatGPT calls are scripted.");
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

function createProjectSidebarReply(
  projectName: string,
  projectId: string,
): ChatGptHttp {
  return {
    status: 200,
    bodyText: JSON.stringify({
      items: [{ gizmo: { id: projectId, display: { name: projectName } } }],
    }),
  };
}

function createHistoryReply(
  conversations: readonly {
    id: string;
    title: string;
    templateId?: string;
  }[],
): ChatGptHttp {
  const listedConversations: Record<string, string>[] = [];

  for (const conversation of conversations) {
    const listed: Record<string, string> = {
      id: conversation.id,
      title: conversation.title,
    };

    if (conversation.templateId != null) {
      listed["conversation_template_id"] = conversation.templateId;
    }

    listedConversations.push(listed);
  }

  return {
    status: 200,
    bodyText: JSON.stringify({ items: listedConversations }),
  };
}

function createFullHistoryReply(start: number): ChatGptHttp {
  const conversations: { id: string; title: string }[] = [];
  let index = 0;

  while (index < 100) {
    const idNumber = start + index;

    conversations.push({ id: `chat-${idNumber}`, title: `Note ${idNumber}` });
    index += 1;
  }

  return createHistoryReply(conversations);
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

  const callMessage = Reflect.get(argument, "bodyText");

  if (typeof callMessage != "string") {
    return `${method} ${apiPath}`;
  }

  return `${method} ${apiPath} ${callMessage}`;
}
