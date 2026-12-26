// Turn on the composer tools an ask wants: search, image, or research.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";
import type {
  BrowserChatImagePoll,
  BrowserChatMenuCheck,
  BrowserChatMenuChoice,
  BrowserChatResearchMenu,
  BrowserChatToggle,
  BrowserChatTools,
} from "@/providers/shared-page/browser-chat-description.ts";

// The composer shows a chosen tool within this wait. Grok's first click waits longer.
export const TOOL_SHOWN_WAIT_MILLISECONDS = 2_000;
export const TOOL_SHOWN_PAUSE_MILLISECONDS = 200;

interface SiteComposerTools {
  tools: BrowserChatTools;
  siteLabel: string;
}

interface SiteToolsMenu {
  menuCheck: BrowserChatMenuCheck;
  siteLabel: string;
}

export async function chooseComposerTools(
  page: ChromeTab,
  asked: AskTools,
  { tools, siteLabel }: SiteComposerTools,
): Promise<void> {
  const toggles = tools.toggles ?? [];

  for (const toggle of toggles) {
    const isRequested = asked[toggle.askedFlag] == true;

    if (isRequested == false) {
      continue;
    }

    await confirmToggle(page, toggle, siteLabel);
  }

  const imagePoll = tools.imagePoll;
  const isImageRequested = asked.image == true;

  if (imagePoll != null && isImageRequested) {
    await pollImageChoice(page, imagePoll, siteLabel);
  }

  const researchMenu = tools.researchMenu;
  const isResearchRequested = asked.research == true;

  if (researchMenu != null && isResearchRequested) {
    await chooseResearchMenu(page, researchMenu, siteLabel);
  }

  const menuCheck = tools.menuCheck;

  if (menuCheck == null) {
    return;
  }

  for (const menuChoice of menuCheck.choices) {
    const isRequested = asked[menuChoice.askedFlag] == true;

    if (isRequested == false) {
      continue;
    }

    await chooseMenuCheck(page, { menuCheck, siteLabel }, menuChoice);
  }
}

async function confirmToggle(
  page: ChromeTab,
  toggle: BrowserChatToggle,
  siteLabel: string,
): Promise<void> {
  const toggleStatus = await page.evaluate(toggle.getStatus, toggle.label);

  if (toggleStatus == "on") {
    return;
  }

  const clickInPage = toggle.clickInPage;
  let clicked = false;

  if (clickInPage != null) {
    clicked = await page.evaluate(clickInPage, toggle.label);
  }

  if (clickInPage == null) {
    clicked = await page.clickText(toggle.label);
  }

  if (clicked == false) {
    throw new Error(
      `Could not choose ${toggle.label} on this ${siteLabel} page.`,
    );
  }

  const laterStatus = await page.evaluate(toggle.getStatus, toggle.label);

  if (laterStatus == "on") {
    return;
  }

  throw new Error(`Could not see ${toggle.label} turned on for ${siteLabel}.`);
}

async function pollImageChoice(
  page: ChromeTab,
  imagePoll: BrowserChatImagePoll,
  siteLabel: string,
): Promise<void> {
  const alreadyShown = await page.evaluate(imagePoll.isShown);

  if (alreadyShown == "shown") {
    return;
  }

  const deadline = Date.now() + imagePoll.clickWaitMilliseconds;
  let clicked = false;

  while (Date.now() < deadline && clicked == false) {
    clicked = await page.clickText(imagePoll.clickLabel);

    if (clicked == false) {
      await setTimeout(imagePoll.clickPauseMilliseconds);
    }
  }

  if (clicked == false) {
    throw new Error(
      `Could not choose ${imagePoll.clickLabel} on this ${siteLabel} page.`,
    );
  }

  const confirmDeadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;

  while (Date.now() < confirmDeadline) {
    const imageChoice = await page.evaluate(imagePoll.isShown);

    if (imageChoice == "shown") {
      return;
    }

    await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
  }

  throw new Error(
    `Could not see ${imagePoll.confirmLabel} on the ${siteLabel} composer.`,
  );
}

async function chooseResearchMenu(
  page: ChromeTab,
  researchMenu: BrowserChatResearchMenu,
  siteLabel: string,
): Promise<void> {
  const opened = await page.clickFirst([researchMenu.addButtonSelector]);

  if (opened == false) {
    throw new Error(`Could not open the ${siteLabel} tools menu.`);
  }

  const chosen = await page.clickText(researchMenu.choiceLabel);

  if (chosen == false) {
    throw new Error(
      `Could not choose ${researchMenu.choiceLabel} on this ${siteLabel} page.`,
    );
  }

  const deadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;
  let isChipShown = false;

  while (Date.now() < deadline) {
    await throwWhenResearchUpgradeIsOpen(page, researchMenu, siteLabel);

    const researchChip = await page.evaluate(researchMenu.getChip);

    if (researchChip == "shown") {
      isChipShown = true;
    }

    await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
  }

  await throwWhenResearchUpgradeIsOpen(page, researchMenu, siteLabel);

  if (isChipShown) {
    return;
  }

  throw new Error(
    `Could not see ${researchMenu.choiceLabel} on the ${siteLabel} composer.`,
  );
}

async function throwWhenResearchUpgradeIsOpen(
  page: ChromeTab,
  researchMenu: BrowserChatResearchMenu,
  siteLabel: string,
): Promise<void> {
  const upgrade = await page.evaluate(researchMenu.getUpgrade);

  if (upgrade != "open") {
    return;
  }

  await page.clickFirst([researchMenu.closeSelector]);

  throw new Error(
    `${siteLabel} ${researchMenu.choiceLabel} is not available on this account.`,
  );
}

async function chooseMenuCheck(
  page: ChromeTab,
  toolsMenu: SiteToolsMenu,
  menuChoice: BrowserChatMenuChoice,
): Promise<void> {
  const { menuCheck, siteLabel } = toolsMenu;

  await setMenuOpen(page, toolsMenu, true);
  await waitForMenuCheck(page, menuCheck, menuChoice.label);

  const menuStatus = await page.evaluate(menuCheck.getCheck, menuChoice.label);

  if (menuStatus != "on") {
    const chosen = await page.clickText(menuChoice.label);

    if (chosen == false) {
      throw new Error(
        `Could not choose ${menuChoice.label} on this ${siteLabel} page.`,
      );
    }

    await setMenuOpen(page, toolsMenu, true);
    await waitForMenuCheck(page, menuCheck, menuChoice.label);
  }

  const laterStatus = await page.evaluate(menuCheck.getCheck, menuChoice.label);

  await setMenuOpen(page, toolsMenu, false);

  if (laterStatus != "on") {
    throw new Error(
      `Could not see ${menuChoice.label} turned on for ${siteLabel}.`,
    );
  }
}

async function waitForMenuCheck(
  page: ChromeTab,
  menuCheck: BrowserChatMenuCheck,
  label: string,
): Promise<void> {
  const deadline = Date.now() + TOOL_SHOWN_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const menuStatus = await page.evaluate(menuCheck.getCheck, label);

    if (menuStatus != "missing") {
      return;
    }

    await setTimeout(TOOL_SHOWN_PAUSE_MILLISECONDS);
  }
}

export async function setMenuOpen(
  page: ChromeTab,
  { menuCheck, siteLabel }: SiteToolsMenu,
  shouldOpen: boolean,
): Promise<void> {
  const isOpen = await page.evaluate(menuCheck.isOpen);

  if (isOpen == shouldOpen) {
    return;
  }

  const clicked = await page.evaluate(menuCheck.clickMenu);

  if (clicked == true) {
    return;
  }

  throw new Error(`Could not open the ${siteLabel} tools menu.`);
}
