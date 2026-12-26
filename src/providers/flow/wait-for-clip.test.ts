import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { waitForFreshClip } from "./wait-for-clip.ts";

vi.mock(import("node:timers/promises"), async (importOriginal) => {
  const timersModule = await importOriginal();

  return {
    ...timersModule,
    setTimeout: vi.fn(async (milliseconds?: number) => {
      vi.setSystemTime(Date.now() + (milliseconds ?? 0));
    }) as typeof timersModule.setTimeout,
  };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("waitForFreshClip", () => {
  test("never returns a clip that was there before", async () => {
    const page = createStudio({ clipId: "old-clip", failedReads: 0 });

    await expect(waitForFreshClip(page, ["old-clip"])).rejects.toThrow(
      "Flow: timed out waiting for the clip to finish rendering.",
    );
  });

  test("returns the clip that was not there before", async () => {
    const page = createStudio({ clipId: "new-clip", failedReads: 0 });

    const freshClip = await waitForFreshClip(page, ["old-clip"]);

    expect(freshClip.id).toBe("new-clip");
  });

  test("reports a failed video once Flow keeps saying it failed", async () => {
    const page = createStudio({ clipId: "", failedReads: 1_000 });
    const startedAt = Date.now();

    await expect(waitForFreshClip(page, [])).rejects.toThrow(
      "Flow reported a failed generation.",
    );

    const waitedMilliseconds = Date.now() - startedAt;

    expect(waitedMilliseconds).toBeGreaterThan(25_000);
    expect(waitedMilliseconds).toBeLessThan(60_000);
  });

  test("keeps waiting when a failure message goes away", async () => {
    const page = createStudio({ clipId: "", failedReads: 4 });

    await expect(waitForFreshClip(page, [])).rejects.toThrow(
      "Flow: timed out waiting for the clip to finish rendering.",
    );
  });
});

interface StudioScript {
  clipId: string;
  failedReads: number;
}

// Shows one clip, and a failure message for the first reads only.
function createStudio({ clipId, failedReads }: StudioScript): ChromeTab {
  let statusReads = 0;

  return createIdleTab({
    async evaluate(browserFunction) {
      if (browserFunction.name == "getTopClipUrl") {
        return `https://flow.google.com/media?name=${clipId}` as never;
      }

      statusReads += 1;

      const failed = statusReads <= failedReads;

      return { generating: false, failed, percent: "" } as never;
    },
  });
}
