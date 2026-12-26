import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { setupClaudeConnector, setupGrokConnector } from "./site-connector.ts";

describe("setupClaudeConnector", () => {
  test("fills the custom connector form and submits it", async () => {
    const clicked: string[] = [];
    const labels: string[] = [];
    const filled: string[] = [];
    const page = createIdleTab({
      async clickFirst(selectors) {
        const selector = selectors[0];

        if (selector != null) {
          clicked.push(selector);
        }

        return true;
      },
      async clickText(label) {
        labels.push(label);

        return true;
      },
      async fill(_selectors, prompt) {
        filled.push(prompt);

        return true;
      },
      async evaluate() {
        return false as never;
      },
    });

    await expect(
      setupClaudeConnector(page, "Bridge", "https://example.com/mcp"),
    ).resolves.toEqual({ ready: true });
    expect(labels).toEqual(["Connectors", "Add custom connector"]);
    expect(filled).toEqual(["Bridge", "https://example.com/mcp"]);
    expect(clicked[0]).toBe('[data-testid="user-menu-button"]');
  });

  test("stops when the account menu is missing", async () => {
    const page = createIdleTab();

    await expect(
      setupClaudeConnector(page, "Bridge", "https://example.com/mcp"),
    ).rejects.toThrow("Claude: the account menu was not found.");
  });
});

describe("setupGrokConnector", () => {
  test("opens the custom form and returns to the chat", async () => {
    const visits: string[] = [];
    const labels: string[] = [];
    const filled: string[] = [];
    const page = createIdleTab({
      async goto(url) {
        visits.push(url);
      },
      async clickFirst() {
        return true;
      },
      async clickText(label) {
        labels.push(label);

        return true;
      },
      async fill(_selectors, prompt) {
        filled.push(prompt);

        return true;
      },
      async evaluate() {
        return false as never;
      },
    });

    await expect(
      setupGrokConnector(page, "Bridge", "https://example.com/mcp"),
    ).resolves.toEqual({ ready: true });
    expect(visits).toEqual([
      "https://grok.com/connectors",
      "https://grok.com/",
    ]);
    expect(labels).toEqual(["new connector", "custom"]);
    expect(filled).toEqual(["Bridge", "https://example.com/mcp"]);
  });
});
