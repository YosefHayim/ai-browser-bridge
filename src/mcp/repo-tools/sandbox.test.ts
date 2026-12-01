import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { findSafePath } from "./sandbox.ts";

describe("findSafePath", () => {
  test("rejects symlinks that escape the Target repo", async () => {
    const root = await mkdtemp(join(tmpdir(), "bridge-sandbox-"));
    const outside = await mkdtemp(join(tmpdir(), "bridge-outside-"));

    try {
      await writeFile(join(outside, "secret.txt"), "secret", "utf8");
      await mkdir(join(root, "src"));
      await symlink(outside, join(root, "src", "escape"));

      await expect(findSafePath(root, "src/escape/secret.txt")).rejects.toThrow(
        "Path escapes Target repo",
      );
      expect(await findSafePath(root, "src")).toBe(
        await realpath(join(root, "src")),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });
});
