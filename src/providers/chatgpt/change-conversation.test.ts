// Checks conversation changes and history against a scripted ChatGPT page.

import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  archiveConversation,
  listLooseConversations,
  moveConversation,
  renameConversation,
  searchConversationHistory,
} from "./change-conversation.ts";
import type { ChatGptHttp } from "./chatgpt-api.ts";

class ScriptedChatPage implements ChromeTab {
  readonly asked: string[] = [];
  private currentUrl: string;
  private readonly httpReplies: ChatGptHttp[];
  private httpIndex = 0;
  private readonly menuAnswers: boolean[];
  private menuIndex = 0;

  constructor(
    httpReplies: ChatGptHttp[] = [],
    menuAnswers: boolean[] = [],
    currentUrl = "https://chatgpt.com/",
  ) {
    this.httpReplies = httpReplies;
    this.menuAnswers = menuAnswers;
    this.currentUrl = currentUrl;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.asked.push(`goto ${url}`);
    this.currentUrl = url;
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(): Promise<boolean> {
    return false;
  }

  async clickFirst(): Promise<boolean> {
    return false;
  }

  async pressEnter(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  async clickText(label: string): Promise<boolean> {
    this.asked.push(`click ${label}`);

    return this.takeNextMenuAnswer();
  }

  async hover(): Promise<boolean> {
    return false;
  }

  async setInputFiles(): Promise<boolean> {
    return false;
  }

  async evaluate<Argument, Expected>(
    _browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected> {
    const askedCall = pickAskedCall(argument);

    if (askedCall != null) {
      this.asked.push(askedCall);

      const httpReply = this.httpReplies[this.httpIndex];

      this.httpIndex += 1;

      if (httpReply == null) throw new Error("No scripted ChatGPT reply.");

      return httpReply as Expected;
    }

    if (typeof argument == "string") {
      this.asked.push(`evaluate ${argument}`);
    } else {
      this.asked.push("evaluate archive");
    }

    return this.takeNextMenuAnswer() as Expected;
  }

  async close(): Promise<void> {}

  // Menu retries reuse the last answer. Each ChatGPT call needs its own reply.
  private takeNextMenuAnswer(): boolean {
    const lastIndex = this.menuAnswers.length - 1;

    if (lastIndex < 0) return false;

    const answer = this.menuAnswers[Math.min(this.menuIndex, lastIndex)];

    this.menuIndex += 1;

    if (answer == null) return false;

    return answer;
  }
}

describe("renameConversation", () => {
  test("patches the title and reads it back", async () => {
    const page = new ScriptedChatPage([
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
    const page = new ScriptedChatPage([{ status: 404, bodyText: "" }]);

    await expect(
      renameConversation(page, "missing", "Harbor notes"),
    ).rejects.toThrow("No conversation missing.");
    expect(page.asked).toEqual([
      'PATCH /backend-api/conversation/missing {"title":"Harbor notes"}',
    ]);
  });
});

describe("archiveConversation", () => {
  test("opens the conversation and asks for Archive", async () => {
    const page = new ScriptedChatPage([], [true, true]);

    await archiveConversation(page, "chat-1");

    expect(page.asked).toEqual([
      "goto https://chatgpt.com/c/chat-1",
      "evaluate chat-1",
      "evaluate archive",
    ]);
  });

  test("throws when the conversation menu never opens", async () => {
    const page = new ScriptedChatPage([], [false]);

    await expect(archiveConversation(page, "missing")).rejects.toThrow(
      "No conversation missing.",
    );
    expect(page.asked.includes("evaluate archive")).toBe(false);
  });
});

describe("moveConversation", () => {
  test("patches the conversation into the named project", async () => {
    const page = new ScriptedChatPage([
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
    const page = new ScriptedChatPage([
      { status: 200, bodyText: JSON.stringify({ items: [] }) },
    ]);

    await expect(moveConversation(page, "chat-1", "Bridge")).rejects.toThrow(
      "No project Bridge.",
    );
    expect(page.asked).toEqual(["GET /backend-api/gizmos/snorlax/sidebar"]);
  });

  test("throws when the conversation is missing", async () => {
    const page = new ScriptedChatPage([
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
    const page = new ScriptedChatPage([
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
    const page = new ScriptedChatPage([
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
    const page = new ScriptedChatPage([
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
    const page = new ScriptedChatPage();
    const found = await searchConversationHistory(page, "   ");

    expect(found).toEqual([]);
    expect(page.asked).toEqual([]);
  });
});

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

function pickAskedCall(argument: unknown): string | undefined {
  if (typeof argument != "object" || argument == null) return undefined;

  const method = Reflect.get(argument, "method");
  const apiPath = Reflect.get(argument, "apiPath");
  const isApiCall = typeof method == "string" && typeof apiPath == "string";

  if (isApiCall == false) return undefined;

  const callMessage = Reflect.get(argument, "bodyText");

  if (typeof callMessage != "string") return `${method} ${apiPath}`;

  return `${method} ${apiPath} ${callMessage}`;
}
