import { describe, expect, test } from "vitest";
import { describeProjectReport } from "@/providers/chatgpt/projects/report.ts";

describe("describeProjectReport", () => {
  test("prints project names, and a dry run notice when nothing matches", () => {
    expect(
      describeProjectReport({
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
      describeProjectReport({
        projects: [{ id: "g-p-bridge", name: "Bridge" }],
        matches: [],
        skipped: [],
        moved: [],
        notice: "Dry run. Nothing was moved.",
      }),
    ).toBe("Dry run. Nothing was moved.\n");
  });
});

describe("describeProjectReport skips", () => {
  test("prints matches and keeps untitled chats as a count", () => {
    expect(
      describeProjectReport({
        projects: [],
        matches: [
          {
            chatId: "1",
            title: "Bridge notes",
            projectId: "g-p-bridge",
            projectName: "Bridge",
          },
        ],
        skipped: [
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
        ],
        moved: [],
        notice: "Dry run. Nothing was moved.",
      }),
    ).toBe(
      "Bridge notes -> Bridge\n" +
        "skip Bridge desk notes: matches more than one project\n" +
        "1 chat stays loose.\n" +
        "Dry run. Nothing was moved.\n",
    );
  });
});
