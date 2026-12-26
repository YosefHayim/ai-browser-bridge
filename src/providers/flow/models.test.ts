import { describe, expect, test } from "vitest";
import { flow } from "./flow.ts";
import { ScriptedFlowPage } from "./scripted-flow-page.ts";

describe("GoogleFlow", () => {
  test("chooseModel clicks the name the menu shows", async () => {
    const page = new ScriptedFlowPage();
    const chosen = await flow.chooseModel(page, "Veo 3.1");

    expect(chosen).toBe("Veo 3.1");
    expect(page.clicks).toContain('button[aria-label="Select model family"]');
    expect(page.clicks).toContain("Veo 3.1");

    const unlisted = new ScriptedFlowPage();

    await expect(flow.chooseModel(unlisted, "zzzz")).rejects.toThrow(
      'Flow: no model matches "zzzz". Available: Veo 3.1',
    );

    const missing = new ScriptedFlowPage();

    missing.missingClick = true;

    await expect(flow.chooseModel(missing, "Veo 3.1")).rejects.toThrow(
      "Flow: the model menu was not found.",
    );
  });
});
