import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { idleTab } from "./idle-tab.ts";
import {
  type FileMatch,
  fileMatches,
  formatProjectReport,
  type LooseChat,
  limitChats,
  matchLooseChats,
} from "./project-list.ts";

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

describe("matchLooseChats", () => {
  test("files a title that contains one project name", () => {
    const plan = matchLooseChats(chats, projects);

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

describe("limitChats", () => {
  test("keeps one exact title", () => {
    expect(limitChats(chats, "Bridge notes")).toEqual([
      { id: "1", title: "Bridge notes" },
    ]);
    expect(limitChats(chats, undefined)).toEqual(chats);
  });
});

describe("formatProjectReport", () => {
  test("prints project names, and a dry run notice when nothing matches", () => {
    expect(
      formatProjectReport({
        projects: [
          { id: "g-p-bridge", name: "Bridge" },
          { id: "g-p-desk", name: "Desk" },
        ],
        matches: [],
        skipped: [],
        moved: [],
      }),
    ).toBe("Bridge\nDesk\n");
    expect(
      formatProjectReport({
        projects: [{ id: "g-p-bridge", name: "Bridge" }],
        matches: [],
        skipped: [],
        moved: [],
        notice: "Dry run. Nothing was moved.",
      }),
    ).toBe("Dry run. Nothing was moved.\n");
  });
});

describe("fileMatches", () => {
  test("stops on HTTP 429 before the next chat", async () => {
    const calls: string[] = [];
    const page = idleTab({
      evaluate: recordMove(calls),
    });
    const matches: FileMatch[] = [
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
    const result = await fileMatches(page, matches, 0);

    expect(result.moved).toEqual([]);
    expect(result.stopped).toBe(
      "ChatGPT rate-limited a move (HTTP 429). 2 left.",
    );
    expect(calls).toEqual(["/backend-api/conversation/one"]);
  });
});

function recordMove(calls: string[]): ChromeTab["evaluate"] {
  return async (_browserFunction, argument) => {
    calls.push(readApiPath(argument));

    const http = { status: 429, bodyText: "" };

    return http as never;
  };
}

function readApiPath(argument: unknown): string {
  if (typeof argument != "object" || argument == null) return "";

  const apiPath = Reflect.get(argument, "apiPath");

  if (typeof apiPath != "string") return "";

  return apiPath;
}
