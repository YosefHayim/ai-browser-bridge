// Sends one prompt to ChatGPT's Dot and returns Dot's answer to it.
// Dot is one ongoing thread that never starts a new chat. It posts on its own,
// and it may answer with a short "checking…" bubble before the full answer.

import { setTimeout } from "node:timers/promises";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  type ChatAsk,
  type ChatReply,
  defaultReplyTimeoutMilliseconds,
} from "@/chat/ask-chatgpt.ts";
import { isPromptShown } from "@/chat/shown-prompt.ts";
import { chatgpt } from "@/providers/chatgpt/chatgpt-provider.ts";
import {
  DOT_COMPOSER_SELECTOR,
  DOT_SEND_SELECTOR,
  type DotMessage,
  getDotMessages,
  getDotPageId,
  isDotWorking,
  pickDotAnswer,
} from "@/providers/chatgpt/dot-thread.ts";

const DOT_PAGE_ADDRESS = "https://chatgpt.com/dots/";
// Dot's id as the sidebar gives it: letters, digits, - _ and ~, up to 100.
// Anything else is not put into an address.
const dotPageIdPattern = /^[A-Za-z0-9_~-]{1,100}$/;
const DOT_SIDEBAR_WAIT_MILLISECONDS = 10_000;
const DOT_COMPOSER_WAIT_MILLISECONDS = 20_000;
const DOT_PROMPT_WAIT_MILLISECONDS = 30_000;
// Dot may be quiet between its "checking…" bubble and the full answer.
const DOT_QUIET_MILLISECONDS = 8_000;
const DOT_POLL_MILLISECONDS = 1_000;

export interface DotWaitTiming {
  quietMilliseconds: number;
  pollMilliseconds: number;
}

const defaultDotWaitTiming: DotWaitTiming = {
  quietMilliseconds: DOT_QUIET_MILLISECONDS,
  pollMilliseconds: DOT_POLL_MILLISECONDS,
};

export async function askDot(
  browser: AttachedChrome,
  askRequest: ChatAsk,
): Promise<ChatReply> {
  const page = await openDotPage(browser);

  return await askDotOnPage(page, askRequest, defaultDotWaitTiming);
}

export async function askDotOnPage(
  page: ChromeTab,
  askRequest: ChatAsk,
  waitTiming: DotWaitTiming,
): Promise<ChatReply> {
  const earlierMessages = await page.evaluate(getDotMessages);
  const earlierDotMessages = listEarlierDotMessages(earlierMessages);

  await sendDotPrompt(page, askRequest.prompt);

  var timeoutMs = defaultReplyTimeoutMilliseconds;

  if (askRequest.timeoutMs != null) timeoutMs = askRequest.timeoutMs;

  // The answer is found after our own message, which has to show the prompt,
  // so a reply from another conversation is never accepted.
  const answer = await waitForDotAnswer(
    page,
    askRequest,
    earlierDotMessages,
    timeoutMs,
    waitTiming,
  );

  return {
    provider: "chatgpt",
    reply: answer.text,
    conversationUrl: page.url(),
    choices: answer.choices,
  };
}

// What the page showed before we sent. A message is told apart by its own id,
// so older history loading in above it cannot make an old message look new.
// A page that gives no ids falls back to the position counted from the top.
interface EarlierDotMessages {
  ids: Set<string>;
  count: number;
}

function listEarlierDotMessages(
  messages: readonly DotMessage[],
): EarlierDotMessages {
  const ids = new Set<string>();

  for (const message of messages) {
    const hasId = message.id.length > 0;

    if (hasId) ids.add(message.id);
  }

  return { ids, count: messages.length };
}

// Dot opens in the bridge's own ChatGPT tab, so the tab the user has open is never moved.
export async function openDotPage(browser: AttachedChrome): Promise<ChromeTab> {
  const page = await browser.openPage(chatgpt.homeUrl);
  const dotPageId = await waitForDotPageId(page);

  await page.goto(`${DOT_PAGE_ADDRESS}${dotPageId}`);

  const isOnDotPage = page.url().startsWith(DOT_PAGE_ADDRESS);

  if (isOnDotPage == false) {
    throw new Error("ChatGPT did not open Dot's page. Nothing was sent.");
  }

  await waitForDotComposer(page);

  return page;
}

export async function waitForDotPageId(
  page: ChromeTab,
  waitMilliseconds: number = DOT_SIDEBAR_WAIT_MILLISECONDS,
): Promise<string> {
  const deadline = Date.now() + waitMilliseconds;

  while (Date.now() < deadline) {
    const dotPageId = await page.evaluate(getDotPageId);
    const hasDotPageId = dotPageIdPattern.test(dotPageId);

    if (hasDotPageId) return dotPageId;

    await setTimeout(DOT_POLL_MILLISECONDS);
  }

  const isSignedIn = await chatgpt.isSignedIn(page);

  if (isSignedIn == false) {
    throw new Error(
      "ChatGPT is not signed in. Sign in once in the bridge Chrome.",
    );
  }

  throw new Error(
    "This ChatGPT account has no Dot. Dot is for Pro accounts and is not offered in the EEA, Switzerland or the UK.",
  );
}

async function waitForDotComposer(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + DOT_COMPOSER_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const composerCount = await page.count(DOT_COMPOSER_SELECTOR);
    const hasComposer = composerCount > 0;

    if (hasComposer) return;

    await setTimeout(DOT_POLL_MILLISECONDS);
  }

  throw new Error("Dot's page did not show a message box. Nothing was sent.");
}

async function sendDotPrompt(page: ChromeTab, prompt: string): Promise<void> {
  const didFill = await page.fill([DOT_COMPOSER_SELECTOR], prompt);

  if (didFill == false) {
    throw new Error("Could not type into Dot's message box. Nothing was sent.");
  }

  const didSend = await page.clickFirst([DOT_SEND_SELECTOR]);

  if (didSend == false) {
    throw new Error("Could not press Dot's Send button. Nothing was sent.");
  }
}

async function waitForDotAnswer(
  page: ChromeTab,
  askRequest: ChatAsk,
  earlierDotMessages: EarlierDotMessages,
  timeoutMs: number,
  waitTiming: DotWaitTiming,
): Promise<DotMessage> {
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let lastChangeKey = "";
  let lastChangeAt = startedAt;
  let hasSeenTypingIndicator = false;

  while (Date.now() < deadline) {
    const messages = await page.evaluate(getDotMessages);
    const promptIndex = findSentPromptIndex(
      messages,
      earlierDotMessages,
      askRequest.prompt,
    );
    const hasPrompt = promptIndex != -1;

    if (hasPrompt == false) {
      const isPromptWaitOver =
        Date.now() - startedAt > DOT_PROMPT_WAIT_MILLISECONDS;

      if (isPromptWaitOver) {
        throw new Error(
          "This reply is from another conversation. Nothing was accepted.",
        );
      }

      await setTimeout(waitTiming.pollMilliseconds);
      continue;
    }

    const answer = pickDotAnswer(messages, promptIndex);
    const changeKey = `${messages.length - promptIndex}|${answer?.text}|${answer?.choices.join("\n")}`;
    const hasChanged = changeKey != lastChangeKey;

    if (hasChanged) {
      lastChangeKey = changeKey;
      lastChangeAt = Date.now();

      if (answer != null) await askRequest.listener?.receive(answer.text);
    }

    const isDotWorkingNow = await page.evaluate(isDotWorking);

    if (isDotWorkingNow) hasSeenTypingIndicator = true;

    const hasBeenQuiet =
      Date.now() - lastChangeAt >= waitTiming.quietMilliseconds;
    const isAnswerSettled =
      answer != null && isDotWorkingNow == false && hasBeenQuiet;

    if (isAnswerSettled) {
      if (hasSeenTypingIndicator == false) {
        process.stderr.write(
          "Dot's typing indicator was not seen, so this answer was taken after a quiet wait and may be an interim bubble.\n",
        );
      }

      return answer;
    }

    await setTimeout(waitTiming.pollMilliseconds);
  }

  throw new Error(
    `Dot did not finish answering within ${Math.round(timeoutMs / 1000)} seconds.`,
  );
}

// Our message is the first of our messages that was not on the page before we
// sent and that shows the prompt.
function findSentPromptIndex(
  messages: readonly DotMessage[],
  earlierDotMessages: EarlierDotMessages,
  prompt: string,
): number {
  for (const [index, message] of messages.entries()) {
    if (message.isOurs == false) continue;
    if (isEarlierDotMessage(message, index, earlierDotMessages)) continue;

    const isSentPrompt = isPromptShown(message.text, prompt);

    if (isSentPrompt) return index;
  }

  return -1;
}

function isEarlierDotMessage(
  message: DotMessage,
  index: number,
  earlierDotMessages: EarlierDotMessages,
): boolean {
  const hasId = message.id.length > 0;

  if (hasId) return earlierDotMessages.ids.has(message.id);

  return index < earlierDotMessages.count;
}
