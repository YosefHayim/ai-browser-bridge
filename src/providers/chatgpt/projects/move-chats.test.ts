import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type {
  ChatMove,
  LooseChat,
} from "@/providers/chatgpt/projects/action.ts";
import {
  listChatsWithTitle,
  moveChatsToProjects,
  planChatMoves,
} from "@/providers/chatgpt/projects/move-chats.ts";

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

describe("planChatMoves", () => {
  test("files a title that contains one project name", () => {
    const plan = planChatMoves(chats, projects);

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

describe("moveChatsToProjects", () => {
  test("stops on HTTP 429 before the next chat", async () => {
    const calls: string[] = [];
    const page = createIdleTab({
      evaluate: createRateLimitedMove(calls),
    });
    const plannedMoves: ChatMove[] = [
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
    const moveReport = await moveChatsToProjects(page, plannedMoves, 0);

    expect(moveReport.moved).toEqual([]);
    expect(moveReport.stopped).toBe(
      "ChatGPT rate-limited a move (HTTP 429). 2 left.",
    );
    expect(calls).toEqual(["/backend-api/conversation/one"]);
  });

  test("reports a move that ChatGPT accepted but did not make", async () => {
    const page = createIdleTab({ evaluate: createAcceptedMove([]) });
    const unconfirmedMove: ChatMove = {
      chatId: "one",
      title: "Desk notes",
      projectId: "g-p-desk",
      projectName: "Desk",
    };

    // The fake page always shows the chat in Bridge, never in Desk.
    await expect(
      moveChatsToProjects(page, [unconfirmedMove], 0),
    ).rejects.toThrow('ChatGPT did not confirm the move of "Desk notes".');
  });
});

describe("moveChatsToProjects pause", () => {
  test("moves nothing when the pause came first", async () => {
    const calls: string[] = [];
    const page = createIdleTab({ evaluate: createAcceptedMove(calls) });
    const pause = new AbortController();

    pause.abort();

    const moveReport = await moveChatsToProjects(
      page,
      createBridgeMoves(),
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
    const plannedMoves = createBridgeMoves();

    const moveReport = await moveChatsToProjects(
      page,
      plannedMoves,
      0,
      pause.signal,
    );

    expect(moveReport.moved).toEqual([plannedMoves[0]]);
    expect(moveReport.stopped).toBe(
      "Paused. 1 left. Run it again to continue.",
    );
  });
});

function createBridgeMoves(): ChatMove[] {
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
