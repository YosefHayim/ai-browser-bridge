import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { isSecretFilePath, refuseSecretFiles } from "./secret-file.ts";

const fakeHome = join(tmpdir(), "bridge-home");
let testFolder: string | null = null;

afterEach(async () => {
  if (testFolder != null) {
    await rm(testFolder, { recursive: true, force: true });
  }

  testFolder = null;
});

describe("isSecretFilePath", () => {
  test("finds files in folders that hold keys and sign-ins", () => {
    expect(isSecretFilePath(join(fakeHome, ".ssh", "config"), fakeHome)).toBe(
      true,
    );
    expect(
      isSecretFilePath(join(fakeHome, ".aws", "credentials"), fakeHome),
    ).toBe(true);
    expect(
      isSecretFilePath(join(fakeHome, ".config", "gh", "hosts.yml"), fakeHome),
    ).toBe(true);
    expect(
      isSecretFilePath(
        join(
          fakeHome,
          ".ai-browser-bridge",
          "chrome-profile",
          "Default",
          "Cookies",
        ),
        fakeHome,
      ),
    ).toBe(true);
  });

  test("finds credential file names in any folder", () => {
    for (const fileName of [
      ".env",
      ".env.local",
      ".npmrc",
      ".git-credentials",
      "id_ed25519",
      "server.PEM",
      "signing.key",
    ]) {
      expect(isSecretFilePath(join("project", fileName), fakeHome)).toBe(true);
    }
  });

  test("lets ordinary files through", () => {
    expect(isSecretFilePath(join("project", "notes.txt"), fakeHome)).toBe(
      false,
    );
    expect(isSecretFilePath(join("project", "environment.md"), fakeHome)).toBe(
      false,
    );
    expect(
      isSecretFilePath(join(fakeHome, ".sshx", "notes.txt"), fakeHome),
    ).toBe(false);
  });
});

describe("refuseSecretFiles", () => {
  test("refuses a secret file and names the override flag", async () => {
    await expect(
      refuseSecretFiles([join("project", ".env")], false),
    ).rejects.toThrow("Pass --allow-secret-file to send it anyway.");
  });

  test("refuses an ordinary-looking link to a secret file", async () => {
    testFolder = await mkdtemp(join(tmpdir(), "bridge-secret-"));
    const keyPath = join(testFolder, "server.pem");
    const linkPath = join(testFolder, "notes.txt");

    await writeFile(keyPath, "key");
    await symlink(keyPath, linkPath);

    await expect(refuseSecretFiles([linkPath], false)).rejects.toThrow(
      "Refused to send",
    );
  });

  test("sends a secret file when the user allows it", async () => {
    await expect(
      refuseSecretFiles([join("project", ".env")], true),
    ).resolves.toBeUndefined();
  });

  test("sends ordinary and missing files", async () => {
    await expect(
      refuseSecretFiles([join("project", "missing-notes.txt")], false),
    ).resolves.toBeUndefined();
  });
});

describe("isSecretFilePath more secrets", () => {
  test("finds more credential files and browser profiles", () => {
    for (const fileName of [
      ".envrc",
      ".pypirc",
      "credentials",
      "prod.env",
      "vault.kdbx",
    ]) {
      expect(isSecretFilePath(join("project", fileName), fakeHome)).toBe(true);
    }

    expect(
      isSecretFilePath(
        join(
          fakeHome,
          "Library",
          "Application Support",
          "Google",
          "Chrome",
          "Default",
          "Cookies",
        ),
        fakeHome,
      ),
    ).toBe(true);
    expect(
      isSecretFilePath(
        join(fakeHome, "Library", "Keychains", "login.keychain-db"),
        fakeHome,
      ),
    ).toBe(true);
  });

  test.runIf(process.platform == "darwin" || process.platform == "win32")(
    "finds a secret folder typed in other letter case",
    () => {
      expect(isSecretFilePath(join(fakeHome, ".AWS", "config"), fakeHome)).toBe(
        true,
      );
    },
  );
});
