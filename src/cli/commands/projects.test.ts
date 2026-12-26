import { describe, expect, test } from "vitest";
import { DEFAULT_CHAT_SCROLLS } from "@/providers/chatgpt/projects/action.ts";
import { parseProjectCommand, readScrollCount } from "./projects.ts";

describe("parseProjectCommand", () => {
  test("lists, creates, renames, and files one title", () => {
    expect(parseProjectCommand([], false)).toEqual({
      name: "list",
      dryRun: false,
    });
    expect(
      parseProjectCommand(["create", "Bridge", "file", "check"], false),
    ).toEqual({
      name: "create",
      project: "Bridge file check",
      dryRun: false,
    });
    expect(
      parseProjectCommand(
        ["rename", "Bridge file check", "Bridge file desk"],
        false,
      ),
    ).toEqual({
      name: "rename",
      project: "Bridge file check",
      nextName: "Bridge file desk",
      dryRun: false,
    });
    expect(parseProjectCommand(["file", "Bridge file desk"], true, 12)).toEqual(
      {
        name: "file",
        title: "Bridge file desk",
        dryRun: true,
        scrolls: 12,
      },
    );
    expect(readScrollCount(undefined)).toBe(DEFAULT_CHAT_SCROLLS);
    expect(readScrollCount("40")).toBe(40);
    expect(() => readScrollCount("0")).toThrow(
      "Pass the number of scrolls as a whole number.",
    );
  });

  test("rejects a project command that is missing its name", () => {
    expect(() => parseProjectCommand(["create"], false)).toThrow(
      "Pass the project name.",
    );
    expect(() => parseProjectCommand(["rename", "Bridge"], false)).toThrow(
      "Pass the project name and the new name.",
    );
    expect(() => parseProjectCommand(["drop"], false)).toThrow(
      "Use list, create, rename, or file.",
    );
  });
});
