// Plays back scripted ChatGPT page text for reply tests.
// Each read returns the next frame, then repeats the last one.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export class ScriptedPage implements ChromeTab {
  private readonly frames: string[][];
  private frameIndex = 0;

  constructor(frames: string[][]) {
    this.frames = frames;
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

  async evaluate<Expected>(): Promise<Expected> {
    const frame =
      this.frames[Math.min(this.frameIndex, this.frames.length - 1)];
    this.frameIndex += 1;
    if (frame == null) return [] as Expected;

    return frame as Expected;
  }

  async close(): Promise<void> {}
}
