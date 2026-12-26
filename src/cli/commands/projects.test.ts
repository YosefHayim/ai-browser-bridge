import { describe, expect, test } from "vitest";
import { DEFAULT_CHAT_SCROLLS } from "@/providers/chatgpt/projects/action.ts";
import { pickProjectCommand, pickScrollCount } from "./projects.ts";

describe("pickProjectCommand", () => {
  test("lists, creates, renames, and files one title", () => {
    expect(pickProjectCommand([], false)).toEqual({
      name: "list",
      dryRun: false,
    });
    expect(
      pickProjectCommand(["create", "Bridge", "file", "check"], false),
    ).toEqual({
      name: "create",
      project: "Bridge file check",
      dryRun: false,
    });
    expect(
      pickProjectCommand(
        ["rename", "Bridge file check", "Bridge file desk"],
        false,
      ),
    ).toEqual({
      name: "rename",
      project: "Bridge file check",
      nextName: "Bridge file desk",
      dryRun: false,
    });
    expect(pickProjectCommand(["file", "Bridge file desk"], true, 12)).toEqual({
      name: "file",
      title: "Bridge file desk",
      dryRun: true,
      scrolls: 12,
    });
    expect(pickScrollCount(undefined)).toBe(DEFAULT_CHAT_SCROLLS);
    expect(pickScrollCount("40")).toBe(40);
    expect(() => pickScrollCount("0")).toThrow(
      "Pass the number of scrolls as a whole number.",
    );
  });

  test("rejects a project command that is missing its name", () => {
    expect(() => pickProjectCommand(["create"], false)).toThrow(
      "Pass the project name.",
    );
    expect(() => pickProjectCommand(["rename", "Bridge"], false)).toThrow(
      "Pass the project name and the new name.",
    );
    expect(() => pickProjectCommand(["drop"], false)).toThrow(
      "Use list, create, rename, or file.",
    );
  });
});
