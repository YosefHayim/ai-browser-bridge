import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { rewindLastPrompt } from "./rewind-last-prompt.ts";

describe("rewindLastPrompt", () => {
  test("edits the last prompt and submits the replacement", async () => {
    const steps: string[] = [];

    await rewindLastPrompt(createRewindPage(steps, "clicked"), "Draw a wolf");

    expect(steps).toEqual(["hover", "edit", "fill Draw a wolf", "submit"]);
  });

  test("resends the same prompt when no replacement is given", async () => {
    const steps: string[] = [];

    await rewindLastPrompt(createRewindPage(steps, "clicked"));

    expect(steps).toEqual(["hover", "edit", "submit"]);
  });

  test("waits for the send button after the prompt is filled", async () => {
    const steps: string[] = [];

    await rewindLastPrompt(
      createRewindPage(steps, "clicked", ["missing-submit", "clicked"]),
      "Draw a wolf",
    );

    expect(steps).toEqual([
      "hover",
      "edit",
      "fill Draw a wolf",
      "submit",
      "submit",
    ]);
  });

  test("throws when the edit button is missing", async () => {
    const steps: string[] = [];

    await expect(
      rewindLastPrompt(createRewindPage(steps, "missing-edit")),
    ).rejects.toThrow(
      "Could not find ChatGPT edit button for the last user message.",
    );
    expect(steps).toEqual(["hover", "edit"]);
  });
});

function createRewindPage(
  steps: string[],
  editStep: string,
  submitSteps: readonly string[] = ["clicked"],
) {
  let submitIndex = 0;

  return createIdleTab({
    async hover() {
      steps.push("hover");

      return true;
    },
    async fill(_selectors, prompt) {
      steps.push(`fill ${prompt}`);

      return true;
    },
    async evaluate(browserFunction) {
      const functionName = browserFunction.name;

      if (functionName == "getLastUserPrompt") {
        return "Draw a fox" as never;
      }

      if (functionName == "markLastUserTurn" || functionName == "markEditBox") {
        return "marked" as never;
      }

      if (functionName == "clickLastUserEdit") {
        steps.push("edit");

        return editStep as never;
      }

      if (functionName == "clickRewindSubmit") {
        steps.push("submit");

        const submitStep = submitSteps[submitIndex] ?? "clicked";

        submitIndex += 1;

        return submitStep as never;
      }

      return "missing" as never;
    },
  });
}
