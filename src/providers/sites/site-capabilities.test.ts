import { describe, expect, test } from "vitest";
import { refuseSiteTool } from "./site-capabilities.ts";

describe("refuseSiteTool", () => {
  test("points Grok --mode to --model, where its modes live", () => {
    expect(function askGrokWithMode() {
      refuseSiteTool("Grok", "grok", "mode", true);
    }).toThrow(
      "Grok ask does not take --mode. Pick a choice from the page's model menu with --model.",
    );
  });

  test("keeps the plain refusal for a site with no model menu", () => {
    expect(function askDeepSeekWithMode() {
      refuseSiteTool("Deepseek", "deepseek", "mode", true);
    }).toThrow("Deepseek ask does not take --mode.");
  });

  test("lets Arena take --mode", () => {
    expect(function askArenaWithMode() {
      refuseSiteTool("Arena", "arena", "mode", true);
    }).not.toThrow();
  });
});
