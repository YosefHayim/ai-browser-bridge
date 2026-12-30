import { describe, expect, test, vi } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { setupClaudeConnector, setupGrokConnector } from "./site-connector.ts";

vi.mock(import("node:timers/promises"), async (importOriginal) => {
  const timersModule = await importOriginal();

  return {
    ...timersModule,
    setTimeout: vi.fn(
      async () => {},
    ) as unknown as typeof timersModule.setTimeout,
  };
});

describe("setupClaudeConnector", () => {
  test("fills the custom connector form and submits it", async () => {
    const page = createConnectorTab({ acceptsConnector: true });

    await expect(
      setupClaudeConnector(page, "Bridge", "https://example.com/mcp"),
    ).resolves.toEqual({ ready: true });
    expect(page.labels).toEqual(["Connectors", "Add custom connector"]);
    expect(page.filled).toEqual(["Bridge", "https://example.com/mcp"]);
    expect(page.clicked[0]).toBe('[data-testid="user-menu-button"]');
  });

  test("fails when the new connector never shows in the list", async () => {
    const page = createConnectorTab({ acceptsConnector: false });

    await expect(
      setupClaudeConnector(page, "Bridge", "https://example.com/mcp"),
    ).rejects.toThrow("Claude did not confirm that Bridge was added.");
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
    const page = createConnectorTab({ acceptsConnector: true });

    await expect(
      setupGrokConnector(page, "Bridge", "https://example.com/mcp"),
    ).resolves.toEqual({ ready: true });
    expect(page.visits).toEqual([
      "https://grok.com/connectors",
      "https://grok.com/",
    ]);
    expect(page.labels).toEqual(["new connector", "custom"]);
    expect(page.filled).toEqual(["Bridge", "https://example.com/mcp"]);
  });

  test("fails when the new connector never shows in the list", async () => {
    const page = createConnectorTab({ acceptsConnector: false });

    await expect(
      setupGrokConnector(page, "Bridge", "https://example.com/mcp"),
    ).rejects.toThrow("Grok did not confirm that Bridge was added.");
  });
});

interface ConnectorTab extends ChromeTab {
  visits: string[];
  clicked: string[];
  labels: string[];
  filled: string[];
}

function createConnectorTab(site: { acceptsConnector: boolean }): ConnectorTab {
  const visits: string[] = [];
  const clicked: string[] = [];
  const labels: string[] = [];
  const filled: string[] = [];
  let isConnectorListed = false;
  const tab = createIdleTab({
    async goto(url) {
      visits.push(url);
    },
    async clickFirst(selectors) {
      const selector = selectors[0] ?? "";

      clicked.push(selector);

      if (selector == 'button:text-is("Add")') {
        isConnectorListed = site.acceptsConnector;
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
      return isConnectorListed as never;
    },
  });

  return Object.assign(tab, { visits, clicked, labels, filled });
}
