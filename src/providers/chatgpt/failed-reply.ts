// Reads and retries the error ChatGPT shows when a reply fails.
// ChatGPT puts an alert with a Retry button after the prompt, such as
// "No response from ChatGPT. Check your connection.", and stops replying.

import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import { isExactConversationId } from "./chatgpt-conversations.ts";

// The page's message, and the words of the prompt the failure follows, so the
// failure is put on the answer to that prompt and no other.
// hasAnswerAfterPrompt says ChatGPT wrote some words before it failed, read
// from the page itself so a retry knows whether those words will be replaced.
export interface FailedReply {
  message: string;
  prompt: string;
  hasAnswerAfterPrompt: boolean;
}

type RetryClickStep = "clicked" | "missing-banner";

// A page error is a short sentence. A longer one is cut so the terminal stays readable.
const longestFailedReplyMessage = 300;
const retryStartTimeoutMilliseconds = 10_000;
const retryPollMilliseconds = 250;

// The failed reply after the last prompt, or null when there is none.
// An ask skips alerts it saw before sending. Status, thread, and retry read
// every alert, so a failure still on the page is found again.
export async function getFailedReply(
  page: ChromeTab,
  skipsShownAlerts: boolean,
): Promise<FailedReply | null> {
  let banner: FailedReply | null;

  try {
    banner = await page.evaluate(getFailedReplyBanner, skipsShownAlerts);
  } catch (error) {
    if (isNavigationError(error)) {
      return null;
    }

    throw error;
  }

  if (banner == null) {
    return null;
  }

  // The page script can change what comes back, so the banner is checked before it is read.
  const isReadableBanner =
    typeof banner.message == "string" &&
    typeof banner.prompt == "string" &&
    typeof banner.hasAnswerAfterPrompt == "boolean";

  if (isReadableBanner == false) {
    throw new Error("ChatGPT showed a failed reply the bridge could not read.");
  }

  const safeMessage = removeTerminalControls(banner.message).trim();
  const isMessageEmpty = safeMessage.length == 0;

  if (isMessageEmpty) {
    return {
      message: "ChatGPT could not finish the reply.",
      prompt: banner.prompt,
      hasAnswerAfterPrompt: banner.hasAnswerAfterPrompt,
    };
  }

  const shortMessage = [...safeMessage]
    .slice(0, longestFailedReplyMessage)
    .join("");

  return {
    message: shortMessage,
    prompt: banner.prompt,
    hasAnswerAfterPrompt: banner.hasAnswerAfterPrompt,
  };
}

// Says what failed and how to try again, with the page's own words.
// The retry command is shown only for a whole ChatGPT id, so an odd address
// never puts its own words into a command the reader may copy.
export function describeFailedReply(
  pageMessage: string,
  conversationUrl: string,
): string {
  const failure = `ChatGPT failed to reply: ${pageMessage}`;
  const canReadUrl = URL.canParse(conversationUrl);

  if (canReadUrl == false) {
    return failure;
  }

  // The id is read from the path alone, like the tab retry looks for, so
  // "?q=/c/<id>" never names a chat that retry would not find.
  const conversationPath = new URL(conversationUrl).pathname;
  const conversationId = parseConversationIdFromUrl(conversationPath);
  const hasRetryableId =
    conversationId != null && isExactConversationId(conversationId);

  if (hasRetryableId == false) {
    return failure;
  }

  return `${failure} Run "bridge retry ${conversationId}" to try again.`;
}

// ChatGPT stops replying once it shows a failed reply, so waiting longer would only hide it.
export async function refuseFailedReply(page: ChromeTab): Promise<void> {
  const failedReply = await getFailedReply(page, true);

  if (failedReply == null) {
    return;
  }

  throw new Error(describeFailedReply(failedReply.message, page.url()));
}

// An alert already on the page belongs to an older reply, so a new ask skips it.
// A tab still moving to a new page shows no alert yet, so there is nothing to mark.
export async function markShownFailedReplies(page: ChromeTab): Promise<void> {
  try {
    await page.evaluate(markShownAlerts);
  } catch (error) {
    if (isNavigationError(error)) {
      return;
    }

    throw error;
  }
}

// Clicks the page's own Retry button on the failed reply, then waits until the
// page has dropped that error, so the caller can wait for the new reply.
// The wait ends at the deadline of the whole retry when that comes first.
export async function clickFailedReplyRetry(
  page: ChromeTab,
  deadline: number,
): Promise<void> {
  // A fresh mark per click, so a page cannot fake or reuse the mark of this retry.
  const retryMark = randomUUID();
  const clickStep = await page.evaluate(clickRetryOnFailedReply, retryMark);

  if (clickStep != "clicked") {
    throwRetryFailure(clickStep);
  }

  const startDeadline = Math.min(
    deadline,
    Date.now() + retryStartTimeoutMilliseconds,
  );

  while (Date.now() < startDeadline) {
    await setTimeout(retryPollMilliseconds);

    let isRetriedAlertShown = true;

    try {
      isRetriedAlertShown = await page.evaluate(hasRetriedAlert, retryMark);
    } catch (error) {
      if (isNavigationError(error) == false) {
        throw error;
      }
    }

    if (isRetriedAlertShown == false) {
      return;
    }
  }

  throw new Error(
    "Clicked Retry, but ChatGPT still shows the error. Check the tab before retrying again.",
  );
}

function throwRetryFailure(step: string): never {
  switch (step) {
    case "missing-banner":
      throw new Error("This conversation has no failed reply to retry.");
    default:
      throw new Error(`Could not retry the failed reply (${step}).`);
  }
}

function getFailedReplyBanner(skipsShownAlerts: boolean): FailedReply | null {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // Only the conversation counts, so a toast elsewhere on the page is never read as a failed reply.
  const conversation = document.querySelector(
    "[data-chatgpt-conversation-selection-target]",
  );

  if (conversation == null) {
    return null;
  }

  const prompts = conversation.querySelectorAll(
    '[data-content-search-unit-key$=":user"]',
  );
  const lastPrompt = prompts.item(prompts.length - 1);

  if (lastPrompt == null) {
    return null;
  }

  const alerts = conversation.querySelectorAll('[role="alert"]');
  let banner: Element | null = null;
  let isAfterPrompt = false;
  let isShownBefore = false;
  let hasRetryButton = false;

  for (const alert of alerts) {
    // An alert marked before the prompt was sent belongs to an older reply.
    isShownBefore = skipsShownAlerts && alert.hasAttribute("data-bridge-seen");

    if (isShownBefore) {
      continue;
    }

    // Only ChatGPT's own Retry button makes an alert a failed reply. Another
    // alert with a button may be a notice next to a good answer.
    hasRetryButton = false;

    for (const button of alert.querySelectorAll("button")) {
      if ((button.textContent ?? "").trim() == "Retry") {
        hasRetryButton = true;
      }
    }

    if (hasRetryButton == false) {
      continue;
    }

    isAfterPrompt =
      (lastPrompt.compareDocumentPosition(alert) &
        Node.DOCUMENT_POSITION_FOLLOWING) !=
      0;

    if (isAfterPrompt == false) {
      continue;
    }

    banner = alert;
  }

  if (banner == null) {
    return null;
  }

  // The message without the Retry label: "No response from ChatGPT. Check your connection."
  const bannerCopy = banner.cloneNode(true);

  if (bannerCopy instanceof Element == false) {
    return null;
  }

  for (const button of bannerCopy.querySelectorAll("button")) {
    button.remove();
  }

  // The prompt is read the way the thread reads it, so the two can be compared.
  const messageNode = lastPrompt.querySelector<HTMLElement>(
    '[data-markdown-text-tone="user-message"]',
  );
  let spacedPrompt = lastPrompt.textContent ?? "";

  if (messageNode != null) {
    // biome-ignore lint/performance/useDomNodeTextContent: the rendered text keeps the line breaks
    spacedPrompt = messageNode.innerText;
  }

  const spacedWordings = [bannerCopy.textContent ?? "", spacedPrompt];
  const collapsedWordings: string[] = [];
  let collapsedWords = "";
  let wasPreviousSpace = false;
  let isSpace = false;

  for (const spacedWords of spacedWordings) {
    collapsedWords = "";
    wasPreviousSpace = false;

    for (const character of spacedWords) {
      isSpace = " \n\r\t\f\v\u00a0".includes(character);

      if (isSpace) {
        wasPreviousSpace = collapsedWords.length > 0;
        continue;
      }

      if (wasPreviousSpace) {
        collapsedWords += " ";
      }

      wasPreviousSpace = false;
      collapsedWords += character;
    }

    collapsedWordings.push(collapsedWords);
  }

  let promptWords = collapsedWordings[1] ?? "";

  if (promptWords.startsWith("You said:")) {
    promptWords = promptWords.slice("You said:".length).trim();
  }

  // An answer unit after the prompt with any words means ChatGPT wrote part of
  // the reply before it failed. The alert itself is left out of those words.
  const units = conversation.querySelectorAll("[data-content-search-unit-key]");
  let hasAnswerAfterPrompt = false;
  let isAnswerUnit = false;
  let isUnitAfterPrompt = false;
  let unitCopy: Node | null = null;
  let answerNode: Element | null = null;
  let answerWords = "";

  for (const unit of units) {
    isAnswerUnit = (
      unit.getAttribute("data-content-search-unit-key") ?? ""
    ).endsWith(":assistant");

    if (isAnswerUnit == false) {
      continue;
    }

    isUnitAfterPrompt =
      (lastPrompt.compareDocumentPosition(unit) &
        Node.DOCUMENT_POSITION_FOLLOWING) !=
      0;

    if (isUnitAfterPrompt == false) {
      continue;
    }

    unitCopy = unit.cloneNode(true);

    if (unitCopy instanceof Element == false) {
      continue;
    }

    for (const alert of unitCopy.querySelectorAll('[role="alert"]')) {
      alert.remove();
    }

    answerNode =
      unitCopy.querySelector(
        '[data-markdown-text-style="assistant-message"]',
      ) ?? unitCopy;
    answerWords = (answerNode.textContent ?? "").replace("ChatGPT said:", "");

    for (const character of answerWords) {
      if (" \n\r\t\f\v\u00a0".includes(character) == false) {
        hasAnswerAfterPrompt = true;
      }
    }
  }

  return {
    message: (collapsedWordings[0] ?? "").slice(0, 2_000),
    prompt: promptWords,
    hasAnswerAfterPrompt,
  };
}

function markShownAlerts(): number {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  const alerts = document.querySelectorAll('[role="alert"]');

  for (const alert of alerts) {
    alert.setAttribute("data-bridge-seen", "");
  }

  return alerts.length;
}

function clickRetryOnFailedReply(retryMark: string): RetryClickStep {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // The banner is found the same way getFailedReplyBanner finds it, every alert
  // counted, and the button is clicked in this same call, so the page cannot change in between.
  const conversation = document.querySelector(
    "[data-chatgpt-conversation-selection-target]",
  );

  if (conversation == null) {
    return "missing-banner";
  }

  const prompts = conversation.querySelectorAll(
    '[data-content-search-unit-key$=":user"]',
  );
  const lastPrompt = prompts.item(prompts.length - 1);

  if (lastPrompt == null) {
    return "missing-banner";
  }

  const alerts = conversation.querySelectorAll('[role="alert"]');
  let banner: Element | null = null;
  let retryButton: HTMLButtonElement | null = null;
  let alertRetryButton: HTMLButtonElement | null = null;
  let isAfterPrompt = false;

  for (const alert of alerts) {
    // Only the button labeled exactly Retry. Any other button could do something else.
    alertRetryButton = null;

    for (const button of alert.querySelectorAll("button")) {
      if ((button.textContent ?? "").trim() == "Retry") {
        alertRetryButton = button;
      }
    }

    if (alertRetryButton == null) {
      continue;
    }

    isAfterPrompt =
      (lastPrompt.compareDocumentPosition(alert) &
        Node.DOCUMENT_POSITION_FOLLOWING) !=
      0;

    if (isAfterPrompt == false) {
      continue;
    }

    banner = alert;
    retryButton = alertRetryButton;
  }

  if (banner == null || retryButton == null) {
    return "missing-banner";
  }

  // Seen, so the reply wait does not stop on this old error while ChatGPT retries.
  banner.setAttribute("data-bridge-seen", "");
  banner.setAttribute("data-bridge-retried", retryMark);
  retryButton.click();

  return "clicked";
}

function hasRetriedAlert(retryMark: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  const retriedAlerts = document.querySelectorAll("[data-bridge-retried]");

  for (const retriedAlert of retriedAlerts) {
    if (retriedAlert.getAttribute("data-bridge-retried") == retryMark) {
      return true;
    }
  }

  return false;
}
