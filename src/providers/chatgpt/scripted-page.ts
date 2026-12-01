// Plays back scripted ChatGPT page text for reply tests.
// Each read returns the next frame, then repeats the last one.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export class ScriptedPage implements ChromeTab {
  private readonly frames: string[][];
  private frameIndex = 0;
  private remainingNavigation: number;

  constructor(frames: string[][], navigationCount = 0) {
    this.frames = frames;
    this.remainingNavigation = navigationCount;
  }

  url(): string {
    return "https://chatgpt.com/c/kept";
  }

  async goto(): Promise<void> {}

  async count(): Promise<number> {
    return 0;
  }

  async fill(): Promise<boolean> {
    return true;
  }

  async clickFirst(): Promise<boolean> {
    return true;
  }

  async pressEnter(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  async hover(): Promise<boolean> {
    return false;
  }

  async clickText(): Promise<boolean> {
    return false;
  }

  async setInputFiles(): Promise<boolean> {
    return true;
  }

  async evaluate<Expected>(): Promise<Expected> {
    // The count throws the destroyed-context error before the scripted frames.
    if (this.remainingNavigation > 0) {
      this.remainingNavigation -= 1;

      throw new Error(
        "page.evaluate: Execution context was destroyed, most likely because of a navigation",
      );
    }

    const frame =
      this.frames[Math.min(this.frameIndex, this.frames.length - 1)];

    this.frameIndex += 1;

    if (frame == null) return [] as Expected;

    return frame as Expected;
  }

  async close(): Promise<void> {}
}
