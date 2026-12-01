// Types a prompt into the ChatGPT composer and sends it.
// It fills the box, then clicks Send or presses Enter.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export async function sendPrompt(
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const composerSelectors = [
    'textarea[name="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
    "textarea",
  ];
  const didFill = await page.fill(composerSelectors, prompt);
  const isComposerMissing = didFill == false;

  if (isComposerMissing) throw new Error("ChatGPT composer was not found");

  await waitForSendButton(page);

  const submitSelectors = [
    'button[data-testid="send-button"]',
    'button[aria-label="Send message"]',
    'button[aria-label="Send prompt"]',
    'button[aria-label="Send"]',
    'button[aria-label="Submit"]',
  ];
  const didSubmit = await page.clickFirst(submitSelectors);

  if (didSubmit == false) await page.pressEnter();
}

async function waitForSendButton(page: ChromeTab): Promise<void> {
  var attempt = 0;

  while (attempt < 20) {
    const ready = await page.evaluate(readSendReady);

    if (ready == "ready" || ready == "missing") return;

    await delay(500);
    attempt += 1;
  }
}

function readSendReady(): string {
  const buttons = document.querySelectorAll("button");
  var label = "";
  var testId = "";

  for (const button of buttons) {
    label = button.getAttribute("aria-label") ?? "";
    testId = button.getAttribute("data-testid") ?? "";

    const isSend =
      testId == "send-button" ||
      label == "Send" ||
      label == "Send message" ||
      label == "Send prompt";

    if (isSend == false) continue;
    if (button.hasAttribute("disabled")) return "disabled";
    if (button.getAttribute("aria-disabled") == "true") return "disabled";

    return "ready";
  }

  return "missing";
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
