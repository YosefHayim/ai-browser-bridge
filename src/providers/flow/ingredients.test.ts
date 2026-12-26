import { describe, expect, test } from "vitest";
import { flow } from "./flow.ts";
import { ScriptedFlowPage } from "./scripted-flow-page.ts";

describe("GoogleFlow", () => {
  test("listIngredients reads ingredient ids and errors when the composer is missing", async () => {
    const page = new ScriptedFlowPage();
    const ingredients = await flow.listIngredients(page);

    expect(page.evaluated).toEqual(["listIngredientMediaUrls"]);
    expect(ingredients).toEqual([
      {
        id: "ing-a",
        url: "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=ing-a",
        index: 0,
      },
    ]);

    const missing = new ScriptedFlowPage();

    missing.missingRead = "listIngredientMediaUrls";

    await expect(flow.listIngredients(missing)).rejects.toThrow(
      "Flow ingredient list is missing.",
    );
  });

  test("removeIngredient clicks the cancel control and errors when it is missing", async () => {
    const page = new ScriptedFlowPage();

    await flow.removeIngredient(page, "ing-a");

    expect(page.clicks).toContain('[data-bridge-ingredient-remove="1"]');

    const missing = new ScriptedFlowPage();

    missing.missingRead = "tagIngredientRemove";

    await expect(flow.removeIngredient(missing, "ing-a")).rejects.toThrow(
      "Flow ingredient not found: ing-a",
    );
  });

  test("clearIngredients removes the ingredient and errors when cancel is missing", async () => {
    const page = new ScriptedFlowPage();
    const removed = await flow.clearIngredients(page);

    expect(removed).toBe(1);
    expect(page.clicks).toContain('[data-bridge-ingredient-remove="1"]');

    const missing = new ScriptedFlowPage();

    missing.missingRead = "tagIngredientRemove";

    await expect(flow.clearIngredients(missing)).rejects.toThrow(
      "Flow ingredient not found: ing-a",
    );
  });
});
