// Adds a custom connector in Claude settings or on Grok's connector page.
// ChatGPT still turns a connector on inside a chat. That stays a chat action.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

const CLAUDE_ACCOUNT_MENU = '[data-testid="user-menu-button"]';
const CLAUDE_SETTINGS = '[data-testid="user-menu-settings"]';
const CLAUDE_ADD_CONNECTOR = 'button[aria-label="Add connector"]';
const CLAUDE_NAME_FIELD = 'input[placeholder="Name"]';
const CLAUDE_URL_FIELD = 'input[placeholder="Remote MCP server URL"]';
const CONNECTOR_CLOSE = '[role="dialog"] button[aria-label="Close"]';
const GROK_CONNECTORS_URL = "https://grok.com/connectors";
const GROK_HOME_URL = "https://grok.com/";

const addedConnectorAttempts = 20;
const addedConnectorPauseMilliseconds = 500;

const SUBMIT_BUTTONS = [
  'button:text-is("Add")',
  'button:text-is("Create")',
  'button:text-is("Connect")',
  'button:text-is("Save")',
];

const CONFIRM_BUTTONS = [
  'button:text-is("Add anyway")',
  'button:text-is("Confirm")',
  'button:text-is("Continue")',
  'button:text-is("Allow")',
];

const GROK_NAME_FIELDS = [
  'input[placeholder*="Name" i]',
  'input[name*="name" i]',
  'input[aria-label*="Name" i]',
];

const GROK_URL_FIELDS = [
  'input[placeholder*="Server" i]',
  'input[placeholder*="URL" i]',
  'input[placeholder*="mcp" i]',
  'input[type="url"]',
];

export async function setupClaudeConnector(
  page: ChromeTab,
  connectorName: string,
  connectorUrl: string,
): Promise<{ ready: true }> {
  const openedMenu = await page.clickFirst([CLAUDE_ACCOUNT_MENU]);

  if (openedMenu == false) {
    throw new Error("Claude: the account menu was not found.");
  }

  const openedSettings = await page.clickFirst([CLAUDE_SETTINGS]);

  if (openedSettings == false) {
    throw new Error("Claude: Settings was not found.");
  }

  const openedConnectors = await page.clickText("Connectors");

  if (openedConnectors == false) {
    throw new Error("Claude: Connectors was not found.");
  }

  const alreadyListed = await page.evaluate(isConnectorListed, [connectorName]);

  if (alreadyListed == true) {
    return { ready: true };
  }

  const openedAdd = await page.clickFirst([CLAUDE_ADD_CONNECTOR]);

  if (openedAdd == false) {
    throw new Error("Claude: Add connector was not found.");
  }

  const openedCustom = await page.clickText("Add custom connector");

  if (openedCustom == false) {
    throw new Error("Claude: Add custom connector was not found.");
  }

  const named = await page.fill([CLAUDE_NAME_FIELD], connectorName);

  if (named == false) {
    throw new Error("Claude: the connector name field was not found.");
  }

  const addressed = await page.fill([CLAUDE_URL_FIELD], connectorUrl);

  if (addressed == false) {
    throw new Error("Claude: the connector address field was not found.");
  }

  const added = await page.clickFirst(SUBMIT_BUTTONS);

  if (added == false) {
    throw new Error("Claude: Add was not found.");
  }

  const isAdded = await confirmAndWaitForConnector(page, [connectorName]);

  if (isAdded == false) {
    throw new Error(`Claude did not confirm that ${connectorName} was added.`);
  }

  await page.clickFirst([CONNECTOR_CLOSE]);

  return { ready: true };
}

export async function setupGrokConnector(
  page: ChromeTab,
  connectorName: string,
  connectorUrl: string,
): Promise<{ ready: true }> {
  await page.goto(GROK_CONNECTORS_URL);

  // Grok's installed row shows the server host, not only the typed name.
  const connectorHost = parseConnectorHost(connectorUrl);
  const connectorLabels = [connectorName, connectorHost, connectorUrl];
  const alreadyListed = await page.evaluate(isConnectorListed, connectorLabels);

  if (alreadyListed == true) {
    await page.goto(GROK_HOME_URL);

    return { ready: true };
  }

  const openedNew = await page.clickText("new connector");

  if (openedNew == false) {
    throw new Error("Grok: the new connector control was not found.");
  }

  const openedCustom = await page.clickText("custom");

  if (openedCustom == false) {
    throw new Error("Grok: Custom was not found.");
  }

  const named = await page.fill(GROK_NAME_FIELDS, connectorName);

  if (named == false) {
    throw new Error("Grok: the connector name field was not found.");
  }

  const addressed = await page.fill(GROK_URL_FIELDS, connectorUrl);

  if (addressed == false) {
    throw new Error("Grok: the connector address field was not found.");
  }

  const added = await page.clickFirst(SUBMIT_BUTTONS);

  if (added == false) {
    throw new Error("Grok: Add was not found.");
  }

  const isAdded = await confirmAndWaitForConnector(page, connectorLabels);

  if (isAdded == false) {
    throw new Error(`Grok did not confirm that ${connectorName} was added.`);
  }

  await page.goto(GROK_HOME_URL);

  return { ready: true };
}

// The confirm window can come late or not at all, so each look at the list
// first tries to confirm.
async function confirmAndWaitForConnector(
  page: ChromeTab,
  connectorLabels: string[],
): Promise<boolean> {
  let attempt = 0;
  let hasConfirmed = false;

  while (attempt < addedConnectorAttempts) {
    if (hasConfirmed == false) {
      hasConfirmed = await page.clickFirst(CONFIRM_BUTTONS);
    }

    const isListed = await page.evaluate(isConnectorListed, connectorLabels);

    if (isListed) {
      return true;
    }

    await setTimeout(addedConnectorPauseMilliseconds);
    attempt += 1;
  }

  return false;
}

function parseConnectorHost(connectorUrl: string): string {
  try {
    return new URL(connectorUrl).hostname;
  } catch (error) {
    const isAddressInvalid = error instanceof TypeError;

    if (isAddressInvalid) {
      return "";
    }

    throw error;
  }
}

// A connector row shows its name as a text of its own. A sentence that only
// mentions the name, or a chat with that title in the sidebar, does not count.
function isConnectorListed(connectorLabels: string[]): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let settingsElements = document.querySelectorAll('[role="dialog"] *');

  if (settingsElements.length == 0) {
    settingsElements = document.querySelectorAll("body *");
  }

  for (const settingsElement of settingsElements) {
    if (settingsElement.closest("nav, aside") != null) {
      continue;
    }

    const shownWords = (settingsElement.textContent ?? "").trim();

    if (shownWords.length > 0 && connectorLabels.includes(shownWords)) {
      return true;
    }
  }

  return false;
}
