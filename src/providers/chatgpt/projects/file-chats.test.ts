import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type {
  ChatFiling,
  LooseChat,
} from "@/providers/chatgpt/projects/action.ts";
import {
  listChatsWithTitle,
  moveChatFilings,
  planChatFilings,
} from "@/providers/chatgpt/projects/file-chats.ts";

const projects = [
  { id: "g-p-bridge", name: "Bridge" },
  { id: "g-p-desk", name: "Desk" },
  { id: "g-p-ai", name: "AI" },
];

const chats: LooseChat[] = [
  { id: "1", title: "Bridge notes" },
  { id: "2", title: "Bridge desk notes" },
  { id: "3", title: "Daily notes" },
  { id: "4", title: "bridge harbor" },
];

describe("planChatFilings", () => {
  test("files a title that contains one project name", () => {
    const plan = planChatFilings(chats, projects);

    expect(plan.matches).toEqual([
      {
        chatId: "1",
        title: "Bridge notes",
        projectId: "g-p-bridge",
        projectName: "Bridge",
      },
      {
        chatId: "4",
        title: "bridge harbor",
        projectId: "g-p-bridge",
        projectName: "Bridge",
      },
    ]);
    expect(plan.skipped).toEqual([
      {
        chatId: "2",
        title: "Bridge desk notes",
        reason: "matches more than one project",
      },
      {
        chatId: "3",
        title: "Daily notes",
        reason: "no project name in the title",
      },
    ]);
  });
});

describe("listChatsWithTitle", () => {
  test("keeps one exact title", () => {
    expect(listChatsWithTitle(chats, "Bridge notes")).toEqual([
      { id: "1", title: "Bridge notes" },
    ]);
    expect(listChatsWithTitle(chats, undefined)).toEqual(chats);
  });
});

describe("moveChatFilings", () => {
  test("stops on HTTP 429 before the next chat", async () => {
    const calls: string[] = [];
    const page = createIdleTab({
      evaluate: createRateLimitedMove(calls),
    });
    const plannedFilings: ChatFiling[] = [
      {
        chatId: "one",
        title: "Bridge notes",
        projectId: "g-p-bridge",
        projectName: "Bridge",
      },
      {
        chatId: "two",
        title: "Bridge harbor",
        projectId: "g-p-bridge",
        projectName: "Bridge",
      },
    ];
    const moveReport = await moveChatFilings(page, plannedFilings, 0);

    expect(moveReport.moved).toEqual([]);
    expect(moveReport.stopped).toBe(
      "ChatGPT rate-limited a move (HTTP 429). 2 left.",
    );
    expect(calls).toEqual(["/backend-api/conversation/one"]);
  });

  test("reports a move that ChatGPT accepted but did not make", async () => {
    const page = createIdleTab({ evaluate: createAcceptedMove([]) });
    const deskFiling: ChatFiling = {
      chatId: "one",
      title: "Desk notes",
      projectId: "g-p-desk",
      projectName: "Desk",
    };

    // The fake page always shows the chat in Bridge, never in Desk.
    await expect(moveChatFilings(page, [deskFiling], 0)).rejects.toThrow(
      'ChatGPT did not confirm the move of "Desk notes".',
    );
  });
});

describe("moveChatFilings pause", () => {
  test("moves nothing when the pause came first", async () => {
    const calls: string[] = [];
    const page = createIdleTab({ evaluate: createAcceptedMove(calls) });
    const pause = new AbortController();

    pause.abort();

    const moveReport = await moveChatFilings(
      page,
      createBridgeFilings(),
      0,
      pause.signal,
    );

    expect(moveReport.moved).toEqual([]);
    expect(moveReport.stopped).toBe(
      "Paused. 2 left. Run it again to continue.",
    );
    expect(calls).toEqual([]);
  });

  test("finishes the chat being moved, then stops", async () => {
    const calls: string[] = [];
    const pause = new AbortController();
    const acceptMove = createAcceptedMove(calls);
    const page = createIdleTab({
      evaluate: async (browserFunction, argument) => {
        const http = await acceptMove(browserFunction, argument);
        const hasConfirmedFirstMove = calls.length == 2;

        if (hasConfirmedFirstMove) {
          pause.abort();
        }

        return http;
      },
    });
    const filings = createBridgeFilings();

    const moveReport = await moveChatFilings(page, filings, 0, pause.signal);

    expect(moveReport.moved).toEqual([filings[0]]);
    expect(moveReport.stopped).toBe(
      "Paused. 1 left. Run it again to continue.",
    );
  });
});

function createBridgeFilings(): ChatFiling[] {
  return [
    {
      chatId: "one",
      title: "Bridge notes",
      projectId: "g-p-bridge",
      projectName: "Bridge",
    },
    {
      chatId: "two",
      title: "Bridge harbor",
      projectId: "g-p-bridge",
      projectName: "Bridge",
    },
  ];
}

// Each move is a PATCH, then a GET that shows the chat in its new project.
function createAcceptedMove(calls: string[]): ChromeTab["evaluate"] {
  return async (_browserFunction, argument) => {
    calls.push(pickApiPath(argument));

    const http = {
      status: 200,
      bodyText: JSON.stringify({ conversation_template_id: "g-p-bridge" }),
    };

    return { kind: "answered", http } as never;
  };
}

function createRateLimitedMove(calls: string[]): ChromeTab["evaluate"] {
  return async (_browserFunction, argument) => {
    calls.push(pickApiPath(argument));

    const http = { status: 429, bodyText: "" };

    return { kind: "answered", http } as never;
  };
}

function pickApiPath(argument: unknown): string {
  if (typeof argument != "object" || argument == null) {
    return "";
  }

  const apiPath = Reflect.get(argument, "apiPath");

  if (typeof apiPath != "string") {
    return "";
  }

  return apiPath;
}
