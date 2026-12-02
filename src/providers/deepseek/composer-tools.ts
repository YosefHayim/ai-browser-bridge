// Turns on a DeepSeek composer toggle before the prompt is sent.
// Search and DeepThink are the two toggles under the box. --research is DeepThink.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTools } from "@/chat/ask-chatgpt.ts";

export async function chooseDeepSeekTools(
  page: ChromeTab,
  tools: AskTools,
): Promise<void> {
  const isSearchOn = tools.search;
  const isResearchOn = tools.research;

  if (isSearchOn) await chooseDeepSeekToggle(page, "Search");
  if (isResearchOn) await chooseDeepSeekToggle(page, "DeepThink");
}

async function chooseDeepSeekToggle(
  page: ChromeTab,
  toggleName: string,
): Promise<void> {
  const current = await page.evaluate(readDeepSeekToggle, toggleName);

  if (current == "on") return;

  const clicked = await page.evaluate(clickDeepSeekToggle, toggleName);

  if (clicked == false) {
    throw new Error(`Could not choose ${toggleName} on this DeepSeek page.`);
  }

  const currentToggle = await page.evaluate(readDeepSeekToggle, toggleName);

  if (currentToggle == "on") return;

  throw new Error(`Could not see ${toggleName} turned on for DeepSeek.`);
}

function readDeepSeekToggle(toggleName: string): string {
  const toggles = document.querySelectorAll(".ds-toggle-button");

  for (const toggle of toggles) {
    const toggleLabel = (toggle.textContent ?? "").replace(/\s+/g, " ").trim();

    if (toggleLabel != toggleName) continue;

    const className = toggle.getAttribute("class") ?? "";

    if (className.includes("ds-toggle-button--selected")) return "on";

    return "off";
  }

  return "missing";
}

function clickDeepSeekToggle(toggleName: string): boolean {
  const toggles = document.querySelectorAll(".ds-toggle-button");

  for (const toggle of toggles) {
    const toggleLabel = (toggle.textContent ?? "").replace(/\s+/g, " ").trim();

    if (toggleLabel != toggleName) continue;
    if (toggle instanceof HTMLElement == false) continue;

    toggle.click();

    return true;
  }

  return false;
}
