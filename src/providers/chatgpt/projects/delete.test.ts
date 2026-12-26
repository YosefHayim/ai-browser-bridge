// Checks that deleting a project asks the page, and a missing project throws.

import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { deleteProject } from "@/providers/chatgpt/projects/delete.ts";

class ScriptedProjectPage implements ChromeTab {
  readonly asked: string[] = [];
  private readonly answers: boolean[];
  private answerIndex = 0;

  constructor(answers: boolean[]) {
    this.answers = answers;
  }

  url(): string {
    return "https://chatgpt.com/";
  }

  async goto(url: string): Promise<void> {
    this.asked.push(`goto ${url}`);
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(
    selectors: readonly string[],
    typedWords: string,
  ): Promise<boolean> {
    this.asked.push(`fill ${selectors.join(" ")} ${typedWords}`);

    return true;
  }

  async clickFirst(): Promise<boolean> {
    return false;
  }

  async pressEnter(): Promise<void> {}

  async pressEscape(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  async clickText(label: string): Promise<boolean> {
    this.asked.push(`click ${label}`);

    return this.takeNextAnswer();
  }

  async hover(): Promise<boolean> {
    return false;
  }

  async setInputFiles(): Promise<boolean> {
    return false;
  }

  async evaluate<Argument, Expected>(
    _browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected> {
    if (typeof argument == "string") {
      this.asked.push(`evaluate ${argument}`);
    } else {
      this.asked.push("evaluate confirm delete");
    }

    return this.takeNextAnswer() as Expected;
  }

  async close(): Promise<void> {}

  private takeNextAnswer(): boolean {
    const lastIndex = this.answers.length - 1;

    if (lastIndex < 0) {
      return false;
    }

    const answer = this.answers[Math.min(this.answerIndex, lastIndex)];

    this.answerIndex += 1;

    if (answer == null) {
      return false;
    }

    return answer;
  }
}

describe("deleteProject", () => {
  test("asks the page to open Delete and confirm it", async () => {
    const page = new ScriptedProjectPage([true, true, true]);

    await deleteProject(page, "Bridge");

    expect(page.asked).toEqual([
      "goto https://chatgpt.com/projects",
      'fill input[placeholder="Search projects"] Bridge',
      "evaluate Project actions for Bridge",
      "click Delete project",
      "evaluate confirm delete",
    ]);
  });

  test("throws when the project actions menu never opens", async () => {
    const page = new ScriptedProjectPage([false]);

    await expect(deleteProject(page, "Bridge")).rejects.toThrow(
      "No project Bridge.",
    );
    expect(page.asked.includes("click Delete project")).toBe(false);
    expect(page.asked.includes("evaluate confirm delete")).toBe(false);
  });
});
