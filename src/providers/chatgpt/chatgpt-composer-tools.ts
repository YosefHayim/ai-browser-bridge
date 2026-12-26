// Turns on a plus-menu tool before a ChatGPT ask.
// Web search, Create image, and Deep research are the rows on that menu.

import { setTimeout } from "node:timers/promises";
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
  if (tools == null) {
    return;
  }

  if (tools.search) {
    await choosePlusTool(page, "Web search");
  }

  if (tools.image) {
    await choosePlusTool(page, "Create image");
  }

  if (tools.research) {
    await choosePlusTool(page, "Deep research");
  }
}

async function choosePlusTool(page: ChromeTab, label: string): Promise<void> {
  let opened = await page.clickFirst(plusButtons);

  if (opened == false) {
    const clicked = await page.evaluate(clickPlusLabel, "Add files and more");

    opened = clicked == true;
  }

  if (opened == false) {
    const plusButtonNames = await page.evaluate(getPlusButtons);

    throw new Error(`Could not open the ChatGPT plus menu. ${plusButtonNames}`);
  }

  await setTimeout(300);

  const chosen = await page.evaluate(clickPlusMenuTool, label);

  if (chosen != "clicked") {
    throw new Error(
      `Could not choose ${label} on this ChatGPT page. ${chosen}`,
    );
  }

  await page.evaluate(focusComposer);
  await setTimeout(400);

  const composerToolStatus = await page.evaluate(getComposerTool, label);

  if (composerToolStatus == "shown") {
    return;
  }

  throw new Error(
    `Could not see ${label} on the ChatGPT composer. ${composerToolStatus}`,
  );
}

function focusComposer(): void {
  const composerFields = document.querySelectorAll("[contenteditable='true']");
  let chosen: HTMLElement | null = null;

  for (const composerField of composerFields) {
    if (composerField instanceof HTMLElement == false) {
      continue;
    }

    if (composerField.closest("[role='menu']") != null) {
      continue;
    }

    chosen = composerField;
  }

  if (chosen == null) {
    return;
  }

  chosen.click();
}

function clickPlusLabel(label: string): boolean {
  const plusButtons = document.querySelectorAll("button");
  let buttonName = "";

  for (const plusButton of plusButtons) {
    buttonName = plusButton.getAttribute("aria-label") ?? "";

    if (buttonName != label) {
      continue;
    }

    if (plusButton instanceof HTMLElement) {
      plusButton.click();
    }

    return true;
  }

  return false;
}

function clickPlusMenuTool(label: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // The menu row reads "Web search Find real-time news and info", not the selected chip.
  const menuControls = document.querySelectorAll(
    "[role='menuitem'], [role='option'], button, a, div",
  );
  let controlName = "";
  let controlNotes = "";
  let notedCount = 0;
  let menuTool: HTMLElement | null = null;
  let menuToolLength = 0;
  let exact: HTMLElement | null = null;
  let isPlusTool = false;

  for (const menuControl of menuControls) {
    if (menuControl instanceof HTMLElement == false) {
      continue;
    }

    controlName = menuControl.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = menuControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName.includes(label) == false) {
      continue;
    }

    const isControlNameTooLong = controlName.length > label.length + 48;

    if (isControlNameTooLong) {
      continue;
    }

    const isNoteRoomLeft = notedCount < 6;

    if (isNoteRoomLeft) {
      controlNotes += ` [${controlName.slice(0, 48)}]`;
      notedCount += 1;
    }

    if (controlName == label) {
      exact = menuControl;
    }

    isPlusTool = controlName.includes("Visualize anything");

    if (isPlusTool == false) {
      isPlusTool = controlName.includes("Find real-time");
    }

    if (isPlusTool == false) {
      isPlusTool = controlName.includes("Get a detailed report");
    }

    if (isPlusTool == false) {
      continue;
    }

    const isLongerThanChosenTool = controlName.length >= menuToolLength;

    if (menuTool != null && isLongerThanChosenTool) {
      continue;
    }

    menuTool = menuControl;
    menuToolLength = controlName.length;
  }

  let chosen = menuTool;

  if (chosen == null) {
    chosen = exact;
  }

  if (chosen == null) {
    return `missing${controlNotes}`;
  }

  chosen.click();

  return "clicked";
}

function getComposerTool(label: string): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // "Create image Medium" is the selected tool. "Create image Visualize anything" is the menu row.
  const form = document.querySelector("form");
  const scope = form?.parentElement ?? document.body;
  const toolControls = scope.querySelectorAll("button, span, div");
  let controlNotes = "";
  let controlName = "";
  let notedCount = 0;
  let isPlusTool = false;

  for (const toolControl of toolControls) {
    if (toolControl.closest("[role='menu']") != null) {
      continue;
    }

    controlName = toolControl.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = toolControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName.includes(label) == false) {
      continue;
    }

    const isControlNameTooLong = controlName.length > label.length + 40;

    if (isControlNameTooLong) {
      continue;
    }

    isPlusTool = controlName.includes("Visualize anything");

    if (isPlusTool == false) {
      isPlusTool = controlName.includes("Find real-time");
    }

    if (isPlusTool == false) {
      isPlusTool = controlName.includes("Get a detailed report");
    }

    if (isPlusTool) {
      continue;
    }

    return "shown";
  }

  const buttons = scope.querySelectorAll("button");

  for (const button of buttons) {
    if (notedCount == 6) {
      break;
    }

    controlName = button.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = button.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    const isControlNameStillBlank = controlName.length == 0;

    if (isControlNameStillBlank) {
      continue;
    }

    controlNotes += ` [${controlName.slice(0, 40)}]`;
    notedCount += 1;
  }

  return `missing${controlNotes}`;
}

function getPlusButtons(): string {
  const forms = document.querySelectorAll("form");
  let formNotes = `forms ${forms.length}`;
  let buttonName = "";
  let testId = "";

  for (const form of forms) {
    const buttons = form.querySelectorAll("button");

    for (const button of buttons) {
      buttonName = button.getAttribute("aria-label") ?? "";
      testId = button.getAttribute("data-testid") ?? "";
      formNotes += ` [${buttonName}|${testId}]`;
    }
  }

  return formNotes;
}
