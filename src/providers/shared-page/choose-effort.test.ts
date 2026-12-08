import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { claude } from "@/providers/claude/claude.ts";
import type { ListedModelClick } from "@/providers/shared-page/browser-chat.ts";

const effortLevels = ["Low", "Medium", "High", "Extra", "Max"];

interface EffortPageLog {
  clickedTexts: string[];
  clickedLevels: ListedModelClick[];
  pressedEscape: number;
}

function createEffortPage(
  shownButtonLabel: string,
  hasEffortItem: boolean,
  hasWarning = false,
): { page: ReturnType<typeof createIdleTab>; log: EffortPageLog } {
  const log: EffortPageLog = {
    clickedTexts: [],
    clickedLevels: [],
    pressedEscape: 0,
  };
  const page = createIdleTab({
    async clickFirst() {
      return true;
    },
    async count() {
      if (hasEffortItem) return 1;

      return 0;
    },
    async clickText(label: string) {
      const isWarningButton = label.startsWith("Use ");

      if (isWarningButton && hasWarning == false) return false;

      log.clickedTexts.push(label);

      return true;
    },
    async pressEscape() {
      log.pressedEscape += 1;
    },
    async evaluate(browserFunction, argument) {
      if (browserFunction.name == "getEffortLevels") {
        return effortLevels as never;
      }

      if (browserFunction.name == "clickEffortLevel") {
        log.clickedLevels.push(argument as ListedModelClick);

        return true as never;
      }

      if (browserFunction.name == "getControlLabel") {
        return shownButtonLabel as never;
      }

      return false as never;
    },
  });

  return { page, log };
}

describe("chooseReasoning on Claude", () => {
  test("opens Effort and clicks the level the page lists", async () => {
    const { page, log } = createEffortPage("Opus 5.5 High", true);

    await claude.chooseReasoning(page, "high");

    expect(log.clickedTexts).toEqual(["Effort"]);
    expect(log.clickedLevels).toEqual([
      { choiceSelector: "[data-effort-id]", choiceName: "High" },
    ]);
  });

  test("accepts the warning dialog that Extra opens", async () => {
    const { page, log } = createEffortPage("Opus 5.5 Extra", true, true);

    await claude.chooseReasoning(page, "Extra");

    expect(log.clickedTexts).toEqual(["Effort", "Use Extra"]);
  });

  test("refuses an unknown level and lists the shown levels", async () => {
    const { page, log } = createEffortPage("Opus 5.5 Medium", true);

    await expect(claude.chooseReasoning(page, "Ultra")).rejects.toThrow(
      "Could not choose effort Ultra on this Claude page. Available efforts: Low, Medium, High, Extra, Max.",
    );
    expect(log.clickedLevels).toEqual([]);
    expect(log.pressedEscape).toBe(1);
  });

  test("fails when the button does not show the chosen level", async () => {
    const { page } = createEffortPage("Opus 5.5 Medium", true);

    await expect(claude.chooseReasoning(page, "High")).rejects.toThrow(
      "Could not confirm High on this Claude page.",
    );
  });
});
