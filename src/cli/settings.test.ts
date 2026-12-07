import { describe, expect, test } from "vitest";
import { getSettings } from "./settings.ts";

describe("getSettings", () => {
  test("refuses a CDP URL on another computer", async () => {
    await expect(
      getSettings({ repo: process.cwd(), cdpUrl: "http://203.0.113.9:9222" }),
    ).rejects.toThrow("Invalid CDP URL");
  });

  test("keeps a CDP URL on this computer", async () => {
    const settings = await getSettings({
      repo: process.cwd(),
      cdpUrl: "http://127.0.0.1:9333",
    });

    expect(settings.cdpUrl).toBe("http://127.0.0.1:9333");
  });

  test("refuses a debug port outside 1 to 65535", async () => {
    await expect(
      getSettings({ repo: process.cwd(), debugPort: "70000" }),
    ).rejects.toThrow("Invalid debug port");
  });
});

describe("getSettings error text", () => {
  test("does not repeat a password from a refused CDP URL", async () => {
    const refusal = getSettings({
      repo: process.cwd(),
      cdpUrl: "http://u:secret@10.0.0.1:9333",
    });

    await expect(refusal).rejects.toThrow("Invalid CDP URL");
    await expect(refusal).rejects.not.toThrow("secret");
  });
});
