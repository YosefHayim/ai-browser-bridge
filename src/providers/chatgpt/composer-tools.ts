// Turns on a plus-menu tool before a ChatGPT ask.
// Web search, Create image, and Deep research are the rows on that menu.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

const plusButtons = [
  'button[data-testid="composer-plus-btn"]',
  'button[aria-label="Add files and more"]',
  'button[aria-label="Add photos & files"]',
  'button[aria-label="Open attachments menu"]',
];

export async function chooseAskTools(
  page: ChromeTab,
  tools: AskTools | undefined,
): Promise<void> {
  if (tools == null) return;

  if (tools.search) await choosePlusTool(page, "Web search");
  if (tools.image) await choosePlusTool(page, "Create image");
  if (tools.research) await choosePlusTool(page, "Deep research");
}

async function choosePlusTool(page: ChromeTab, label: string): Promise<void> {
  var opened = await page.clickFirst(plusButtons);

  if (opened == false) {
    const clicked = await page.evaluate(clickPlusLabel, "Add files and more");

    opened = clicked == true;
  }

  if (opened == false) {
    const found = await page.evaluate(readPlusButtons);

    throw new Error(`Could not open the ChatGPT plus menu. ${found}`);
  }

  await delay(300);

  const chosen = await page.evaluate(clickMenuRow, label);

  if (chosen != "clicked") {
    throw new Error(
      `Could not choose ${label} on this ChatGPT page. ${chosen}`,
    );
  }

  await page.evaluate(focusComposer);
  await delay(400);

  const shown = await page.evaluate(readComposerTool, label);

  if (shown == "shown") return;

  throw new Error(`Could not see ${label} on the ChatGPT composer. ${shown}`);
}

function focusComposer(): void {
  const boxes = document.querySelectorAll("[contenteditable='true']");
  var chosen: HTMLElement | null = null;

  for (const box of boxes) {
    if (box instanceof HTMLElement == false) continue;
    if (box.closest("[role='menu']") != null) continue;

    chosen = box;
  }

  if (chosen == null) return;

  chosen.click();
}

function clickPlusLabel(label: string): boolean {
  const nodes = document.querySelectorAll("button");
  var name = "";

  for (const node of nodes) {
    name = node.getAttribute("aria-label") ?? "";

    if (name != label) continue;
    if (node instanceof HTMLElement) node.click();

    return true;
  }

  return false;
}

function clickMenuRow(label: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // The menu row reads "Web search Find real-time news and info", not the selected chip.
  const nodes = document.querySelectorAll(
    "[role='menuitem'], [role='option'], button, a, div",
  );
  var name = "";
  var report = "";
  var seen = 0;
  var row: HTMLElement | null = null;
  var rowLength = 0;
  var exact: HTMLElement | null = null;
  var menuRow = false;

  for (const node of nodes) {
    if (node instanceof HTMLElement == false) continue;

    name = node.getAttribute("aria-label") ?? "";

    if (name.length == 0) name = node.textContent ?? "";

    name = name.replaceAll("\n", " ").trim();

    if (name.includes(label) == false) continue;
    if (name.length > label.length + 48) continue;

    if (seen < 6) {
      report += ` [${name.slice(0, 48)}]`;
      seen += 1;
    }

    if (name == label) exact = node;

    menuRow = name.includes("Visualize anything");

    if (menuRow == false) menuRow = name.includes("Find real-time");
    if (menuRow == false) menuRow = name.includes("Get a detailed report");
    if (menuRow == false) continue;
    if (row != null && name.length >= rowLength) continue;

    row = node;
    rowLength = name.length;
  }

  var chosen = row;

  if (chosen == null) chosen = exact;
  if (chosen == null) return `missing${report}`;

  chosen.click();

  return "clicked";
}

function readComposerTool(label: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // "Create image Medium" is the selected tool. "Create image Visualize anything" is the menu row.
  const form = document.querySelector("form");
  const scope = form?.parentElement ?? document.body;
  const nodes = scope.querySelectorAll("button, span, div");
  var report = "";
  var name = "";
  var seen = 0;
  var menuRow = false;

  for (const node of nodes) {
    if (node.closest("[role='menu']") != null) continue;

    name = node.getAttribute("aria-label") ?? "";

    if (name.length == 0) name = node.textContent ?? "";

    name = name.replaceAll("\n", " ").trim();

    if (name.includes(label) == false) continue;
    if (name.length > label.length + 40) continue;

    menuRow = name.includes("Visualize anything");

    if (menuRow == false) menuRow = name.includes("Find real-time");
    if (menuRow == false) menuRow = name.includes("Get a detailed report");
    if (menuRow) continue;

    return "shown";
  }

  const buttons = scope.querySelectorAll("button");

  for (const button of buttons) {
    if (seen == 6) break;

    name = button.getAttribute("aria-label") ?? "";

    if (name.length == 0) name = button.textContent ?? "";

    name = name.replaceAll("\n", " ").trim();

    if (name.length == 0) continue;

    report += ` [${name.slice(0, 40)}]`;
    seen += 1;
  }

  return `missing${report}`;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function readPlusButtons(): string {
  const forms = document.querySelectorAll("form");
  var report = `forms ${forms.length}`;
  var label = "";
  var testId = "";

  for (const form of forms) {
    const buttons = form.querySelectorAll("button");

    for (const button of buttons) {
      label = button.getAttribute("aria-label") ?? "";
      testId = button.getAttribute("data-testid") ?? "";
      report += ` [${label}|${testId}]`;
    }
  }

  return report;
}
