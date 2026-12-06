// Builds a quiet Chrome tab for tests that check one click or one request.
// A test replaces the method it cares about and leaves the rest idle.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export function createIdleTab(
  replacements: Partial<ChromeTab> = {},
): ChromeTab {
  const tab: ChromeTab = {
    url() {
      return "https://chatgpt.com/";
    },
    async goto() {},
    async count() {
      return 0;
    },
    async fill() {
      return false;
    },
    async clickFirst() {
      return false;
    },
    async pressEnter() {},
    async clickLabel() {
      return false;
    },
    async clickText() {
      return false;
    },
    async hover() {
      return false;
    },
    async setInputFiles() {
      return false;
    },
    async evaluate() {
      return undefined as never;
    },
    async close() {},
  };

  if (replacements.url != null) tab.url = replacements.url;
  if (replacements.goto != null) tab.goto = replacements.goto;
  if (replacements.count != null) tab.count = replacements.count;
  if (replacements.fill != null) tab.fill = replacements.fill;
  if (replacements.clickFirst != null) tab.clickFirst = replacements.clickFirst;
  if (replacements.pressEnter != null) tab.pressEnter = replacements.pressEnter;
  if (replacements.clickLabel != null) tab.clickLabel = replacements.clickLabel;
  if (replacements.clickText != null) tab.clickText = replacements.clickText;
  if (replacements.hover != null) tab.hover = replacements.hover;
  if (replacements.setInputFiles != null) {
    tab.setInputFiles = replacements.setInputFiles;
  }
  if (replacements.evaluate != null) tab.evaluate = replacements.evaluate;
  if (replacements.close != null) tab.close = replacements.close;

  return tab;
}
