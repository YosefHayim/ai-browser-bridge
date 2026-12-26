// Runs one design operation in a tab of its own, so a chat you left open in
// the bridge Chrome is never used for a design.

import { setTimeout } from "node:timers/promises";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { AskTarget, ChatReply } from "@/chat/ask-chatgpt.ts";
import { askOnOpenPage } from "@/chat/ask-site.ts";
import { claude } from "@/providers/claude/claude.ts";
import type {
  DesignAction,
  DesignExport,
  DesignTurn,
} from "@/providers/design/action.ts";
import {
  DESIGN_LIST_URL,
  getDesignUrl,
  openDesign,
  openDesignChat,
  startDesign,
} from "@/providers/design/design-page.ts";
import { exportDesign } from "@/providers/design/export-design.ts";
import {
  type ListedDesign,
  listDesigns,
} from "@/providers/design/list-designs.ts";

// A design takes Claude longer than a written answer.
const DEFAULT_DESIGN_WAIT_MILLISECONDS = 900_000;
const EARLIER_TURNS_WAIT_MILLISECONDS = 8_000;
const EARLIER_TURNS_PAUSE_MILLISECONDS = 250;
const STOP_BUTTON = 'button[aria-label="Stop response"]';

interface DesignReply {
  id: string;
  url: string;
  reply: string;
}

interface DesignMessage {
  designId: string;
  message: string;
  turn: DesignTurn;
}

export async function runDesignAction(
  browser: AttachedChrome,
  action: DesignAction,
): Promise<unknown> {
  switch (action.name) {
    case "list":
      return await runList(browser);
    case "create":
      return await runCreate(browser, action.prompt, action.turn);
    case "send":
      return await runSend(browser, action);
    case "open":
      return await runOpen(browser, action.designId);
    case "export":
      return await runExport(browser, action);
  }
}

async function runList(browser: AttachedChrome): Promise<ListedDesign[]> {
  const page = await browser.openSeparatePage(DESIGN_LIST_URL);

  try {
    return await listDesigns(page);
  } finally {
    await page.close();
  }
}

async function runExport(
  browser: AttachedChrome,
  designExport: DesignExport,
): Promise<string> {
  const page = await browser.openSeparatePage(DESIGN_LIST_URL);

  try {
    return await exportDesign(page, designExport);
  } finally {
    await page.close();
  }
}

// The tab stays open, because showing the design is the whole point.
async function runOpen(
  browser: AttachedChrome,
  designId: string,
): Promise<string> {
  const page = await browser.openSeparatePage(DESIGN_LIST_URL);

  await openDesign(page, designId);

  return page.url();
}

// After a failure the tab stays open: Claude may still be working in it.
async function runCreate(
  browser: AttachedChrome,
  prompt: string,
  turn: DesignTurn,
): Promise<DesignReply> {
  const page = await browser.openSeparatePage(DESIGN_LIST_URL);

  const earlierDesigns = await listDesigns(page);

  await startDesign(page);

  const chatReply = await askClaude(page, prompt, turn);

  const designs = await listDesignsAgain(page);
  const newDesign = findNewDesign(earlierDesigns, designs);

  if (newDesign == null) {
    throw new Error(
      `Claude answered, but the new design was not found in the list. Do not create it again: run bridge design list. Its chat is ${chatReply.conversationUrl}`,
    );
  }

  await page.close();

  return { id: newDesign.id, url: newDesign.url, reply: chatReply.reply };
}

// Claude has already made the design here, so a list that fails to open counts
// as empty, and the caller warns not to create the design again.
async function listDesignsAgain(page: ChromeTab): Promise<ListedDesign[]> {
  try {
    await page.goto(DESIGN_LIST_URL);

    return await listDesigns(page);
  } catch {
    return [];
  }
}

// The new chat names its design by an id that stops working, so the design is
// found as the one that was not in the list before.
export function findNewDesign(
  earlierDesigns: readonly ListedDesign[],
  designs: readonly ListedDesign[],
): ListedDesign | undefined {
  const earlierIds = earlierDesigns.map(function getId(design) {
    return design.id;
  });
  const newDesigns = designs.filter(function isNew(design) {
    return earlierIds.includes(design.id) == false;
  });

  if (newDesigns.length != 1) {
    return undefined;
  }

  return newDesigns[0];
}

async function runSend(
  browser: AttachedChrome,
  { designId, message, turn }: DesignMessage,
): Promise<DesignReply> {
  const page = await browser.openSeparatePage(DESIGN_LIST_URL);

  await openDesign(page, designId);
  await openDesignChat(page);
  await waitForEarlierTurns(page);

  const stopButtonCount = await page.count(STOP_BUTTON);

  if (stopButtonCount > 0) {
    throw new Error(
      "Claude is still working on this design. Nothing was sent. Try again when it is done.",
    );
  }

  const chatReply = await askClaude(page, message, turn);

  await page.close();

  return {
    id: designId,
    url: getDesignUrl(designId),
    reply: chatReply.reply,
  };
}

async function askClaude(
  page: ChromeTab,
  message: string,
  turn: DesignTurn,
): Promise<ChatReply> {
  const target: AskTarget = {
    tools: {
      filePaths: turn.filePaths ?? [],
      search: false,
      image: false,
      research: false,
    },
  };

  if (turn.model != null) {
    target.model = turn.model;
  }

  if (turn.reasoning != null) {
    target.reasoning = turn.reasoning;
  }

  return await askOnOpenPage(
    { provider: claude, page },
    {
      prompt: message,
      timeoutMs: turn.replyTimeoutMs ?? DEFAULT_DESIGN_WAIT_MILLISECONDS,
    },
    target,
  );
}

// The chat opens empty for a moment. Without this wait, an earlier answer that
// appears late would be taken for the new one.
async function waitForEarlierTurns(page: ChromeTab): Promise<void> {
  const deadline = Date.now() + EARLIER_TURNS_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    const turns = await claude.getThread(page);

    if (turns.length > 0) {
      return;
    }

    await setTimeout(EARLIER_TURNS_PAUSE_MILLISECONDS);
  }
}
