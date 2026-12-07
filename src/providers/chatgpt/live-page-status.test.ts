import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { getLivePageStatus } from "./live-page-status.ts";

describe("getLivePageStatus", () => {
  test("reports streaming, images still loading, and the limit notice", async () => {
    const page = createIdleTab({
      async evaluate() {
        return {
          streaming: true,
          imagesInProgress: 2,
          assistantLine: "You've hit the image generation limit for today.",
          noticeLines: ["Saved"],
        } as never;
      },
    });

    await expect(getLivePageStatus(page)).resolves.toEqual({
      streaming: true,
      imagesInProgress: 2,
      limitNotice: "You've hit",
    });
  });

  test("reports an idle page when no limit notice is showing", async () => {
    const page = createIdleTab({
      async evaluate() {
        return {
          streaming: false,
          imagesInProgress: 0,
          assistantLine: "A red square.",
          noticeLines: [],
        } as never;
      },
    });

    await expect(getLivePageStatus(page)).resolves.toEqual({
      streaming: false,
      imagesInProgress: 0,
      limitNotice: null,
    });
  });

  test("throws when the page cannot be read", async () => {
    await expect(getLivePageStatus(createIdleTab())).rejects.toThrow(
      "Could not read this ChatGPT page.",
    );
  });
});
