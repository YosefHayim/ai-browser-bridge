import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { deepseek } from "@/providers/deepseek/deepseek.ts";
import { perplexity } from "@/providers/perplexity/perplexity.ts";

describe("chooseTools", () => {
  test("stops the ask when Search does not turn on", async () => {
    const page = createIdleTab({
      async evaluate(browserFunction) {
        if (browserFunction.name == "clickDeepSeekToggle") {
          return true as never;
        }

        return "off" as never;
      },
    });

    await expect(
      deepseek.chooseTools(page, {
        search: true,
        image: false,
        research: false,
      }),
    ).rejects.toThrow("Could not see Search turned on for Deepseek.");
  });

  test("closes an upgrade offer and refuses research", async () => {
    const clickedSelectors: string[][] = [];
    const page = createIdleTab({
      async clickFirst(selectors) {
        clickedSelectors.push([...selectors]);

        return true;
      },
      async clickText() {
        return true;
      },
      async evaluate() {
        return "open" as never;
      },
    });

    await expect(
      perplexity.chooseTools(page, {
        search: false,
        image: false,
        research: true,
      }),
    ).rejects.toThrow(
      "Perplexity Deep Research is not available on this account.",
    );
    expect(clickedSelectors.at(-1)).toEqual(["button[aria-label='Close']"]);
  });
});
