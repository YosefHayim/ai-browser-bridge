import { describe, expect, test } from "vitest";
import { defaultChatScrolls } from "@/providers/chatgpt/project-list.ts";
import { readProjectCommand, readScrollCount } from "./projects.ts";

describe("readProjectCommand", () => {
  test("lists, creates, renames, and files one title", () => {
    expect(readProjectCommand([], false)).toEqual({
      name: "list",
      dryRun: false,
    });
    expect(
      readProjectCommand(["create", "Bridge", "file", "check"], false),
    ).toEqual({
      name: "create",
      project: "Bridge file check",
      dryRun: false,
    });
    expect(
      readProjectCommand(
        ["rename", "Bridge file check", "Bridge file desk"],
        false,
      ),
    ).toEqual({
      name: "rename",
      project: "Bridge file check",
      nextName: "Bridge file desk",
      dryRun: false,
    });
    expect(readProjectCommand(["file", "Bridge file desk"], true, 12)).toEqual({
      name: "file",
      title: "Bridge file desk",
      dryRun: true,
      scrolls: 12,
    });
    expect(readScrollCount(undefined)).toBe(defaultChatScrolls);
    expect(readScrollCount("40")).toBe(40);
    expect(() => readScrollCount("0")).toThrow(
      "Pass the number of scrolls as a whole number.",
    );
  });

  test("rejects a project command that is missing its name", () => {
    expect(() => readProjectCommand(["create"], false)).toThrow(
      "Pass the project name.",
    );
    expect(() => readProjectCommand(["rename", "Bridge"], false)).toThrow(
      "Pass the project name and the new name.",
    );
    expect(() => readProjectCommand(["drop"], false)).toThrow(
      "Use list, create, rename, or file.",
    );
  });
});
