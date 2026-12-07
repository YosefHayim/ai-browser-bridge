import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { findPathInsideFolder } from "./folder-path.ts";

const downloadFolder = resolve("downloads");

describe("findPathInsideFolder", () => {
  test("keeps a file name inside the folder", () => {
    expect(findPathInsideFolder(downloadFolder, "clip.mp4")).toBe(
      join(downloadFolder, "clip.mp4"),
    );
  });

  test("refuses a name that climbs out of the folder", () => {
    expect(findPathInsideFolder(downloadFolder, "../clip.mp4")).toBeNull();
    expect(
      findPathInsideFolder(downloadFolder, join("..", "..", ".ssh", "id_rsa")),
    ).toBeNull();
  });

  test("refuses an absolute path somewhere else", () => {
    expect(
      findPathInsideFolder(downloadFolder, resolve("/etc/passwd")),
    ).toBeNull();
  });

  test("refuses the folder itself", () => {
    expect(findPathInsideFolder(downloadFolder, ".")).toBeNull();
  });

  test("keeps a name that only starts with two dots", () => {
    expect(findPathInsideFolder(downloadFolder, "..notes.txt")).toBe(
      join(downloadFolder, "..notes.txt"),
    );
  });
});
