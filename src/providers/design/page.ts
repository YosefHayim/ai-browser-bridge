// Says what the open Design page is and shows, and waits until it is ready.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { DESIGN_LABEL, isClaudeHost } from "@/providers/design/service.ts";
import type { DesignPageKind, DesignStatus } from "@/providers/design/types.ts";

export const HOME_COMPOSER = '[data-testid="home-composer-input"]';
export const CHAT_COMPOSER = '[data-testid="chat-composer-input"]';
export const STOP_CONTROL = '[data-testid="pill-stop-button"]';
export const DESIGN_COMPOSER_WAIT_MILLISECONDS = 3_000;
export const DESIGN_COMPOSER_POLL_MILLISECONDS = 200;
export const DESIGN_TURN_POLL_MILLISECONDS = 200;
const DESIGN_PROJECT_URL_WAIT_MILLISECONDS = 10_000;

const HOME_COMMANDS = [
  "projects",
  "catalog",
  "model",
  "create",
  "open",
] as const;

const PROJECT_COMMANDS = [
  ...HOME_COMMANDS,
  "read",
  "send",
  "new-conversation",
  "rename-conversation",
  "files",
  "put",
  "rm",
  "download",
  "export",
  "share",
  "rename",
  "duplicate",
  "favorite",
  "use-design-systems",
  "delete",
] as const;

const MANUAL_STEPS = [
  "Publish as artifact",
  "Send to Claude Code",
  "PNG, video, PDF and PowerPoint export",
  "Partner app exports (Connect)",
  "Comments",
  "Version restore",
] as const;

export async function getStatus(page: ChromeTab): Promise<DesignStatus> {
  const pageUrl = page.url();
  const pageKind = pickDesignPageKind(pageUrl);
  const projectId = pickProjectId(pageUrl);
  const isDesignPage = pageKind == "home" || pageKind == "project";

  if (isDesignPage) {
    const hasComposer = await waitForDesignComposer(page);

    if (hasComposer == false) {
      throw new Error(
        `${DESIGN_LABEL}: no composer at ${pageUrl} — sign in at claude.ai in the bridge Chrome.`,
      );
    }
  }

  let projectTitle: string | null = null;
  let model: string | null = null;

  if (isDesignPage) {
    const titleWords = (await page.evaluate(getDesignProjectTitle)).trim();
    const modelWords = (await page.evaluate(getDesignModelLabel)).trim();

    if (titleWords.length > 0) {
      projectTitle = titleWords;
    }

    if (modelWords.length > 0) {
      model = modelWords;
    }
  }

  const stopCount = await page.count(STOP_CONTROL);
  let availableCommands: readonly string[] = HOME_COMMANDS;

  if (pageKind == "project") {
    availableCommands = PROJECT_COMMANDS;
  }

  return {
    place: { pageKind, url: pageUrl, projectId, projectTitle },
    model,
    busy: stopCount > 0,
    availableCommands,
    manual: MANUAL_STEPS,
  };
}

function getDesignProjectTitle(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const titleNode = document.querySelector('[data-testid="project-title"]');

  if (titleNode == null) {
    return "";
  }

  return (titleNode.textContent ?? "").trim();
}

export function getDesignModelLabel(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let labelNode = document.querySelector('button[title="Change model"]');
  let shownWords = "";
  let compact = "";
  let line = "";
  let modelName = "";
  let nameStart = 0;
  const lines: string[] = [];

  if (labelNode == null) {
    labelNode = document.querySelector('[data-testid="model-selector-button"]');
  }

  if (labelNode == null) {
    const buttons = document.querySelectorAll("button");

    for (const button of buttons) {
      shownWords = button.textContent ?? "";

      if (shownWords.trim().length == 0) {
        shownWords = button.getAttribute("aria-label") ?? "";
      }

      compact = "";

      for (const character of shownWords) {
        const isSpace = " \n\r\t".includes(character);

        if (isSpace) {
          continue;
        }

        compact += character;
      }

      const isModelButton =
        compact.slice(0, 5).toLowerCase() == "model" && compact.length > 5;

      if (isModelButton == false) {
        continue;
      }

      labelNode = button;
      break;
    }
  }

  if (labelNode == null) {
    return "";
  }

  const spacedWords = labelNode.textContent ?? "";

  for (const character of spacedWords) {
    const isLineBreak = character == "\n" || character == "\r";

    if (isLineBreak) {
      const trimmedLine = line.trim();

      if (trimmedLine.length > 0) {
        lines.push(trimmedLine);
      }

      line = "";
      continue;
    }

    line += character;
  }

  const lastLine = line.trim();

  if (lastLine.length > 0) {
    lines.push(lastLine);
  }

  const openingLine = lines[0];

  if (openingLine != null && openingLine.toLowerCase() == "model") {
    lines.shift();
  }

  modelName = lines.join(" · ");

  if (modelName.slice(0, 5).toLowerCase() != "model") {
    return modelName;
  }

  nameStart = 5;

  while (nameStart < modelName.length) {
    const mark = modelName[nameStart];
    const isSeparator = mark == " " || mark == "·" || mark == "\t";

    if (isSeparator == false) {
      break;
    }

    nameStart += 1;
  }

  return modelName.slice(nameStart);
}

export function getDesignProjectUrl(projectId: string): string {
  return `https://claude.ai/design/p/${encodeURIComponent(projectId)}`;
}

function pickProjectId(pageUrl: string): string | null {
  if (URL.canParse(pageUrl) == false) {
    return null;
  }

  const parsedUrl = new URL(pageUrl);

  if (parsedUrl.hostname != "claude.ai") {
    return null;
  }

  // A project URL looks like https://claude.ai/design/p/abc-123.
  const projectPrefix = "/design/p/";
  const isProjectPath = parsedUrl.pathname.startsWith(projectPrefix);

  if (isProjectPath == false) {
    return null;
  }

  const pathAfterPrefix = parsedUrl.pathname.slice(projectPrefix.length);
  const projectId = pathAfterPrefix.split("/")[0];

  if (projectId == null || projectId.length == 0) {
    return null;
  }

  return projectId;
}

function pickDesignPageKind(pageUrl: string): DesignPageKind {
  if (isClaudeHost(pageUrl) == false) {
    return "other";
  }

  if (pickProjectId(pageUrl) != null) {
    return "project";
  }

  const pathname = new URL(pageUrl).pathname;
  const isDesignPath = pathname == "/design" || pathname.startsWith("/design/");

  if (isDesignPath) {
    return "home";
  }

  return "other";
}

async function hasDesignComposer(page: ChromeTab): Promise<boolean> {
  const homeCount = await page.count(HOME_COMPOSER);

  if (homeCount > 0) {
    return true;
  }

  const chatCount = await page.count(CHAT_COMPOSER);

  if (chatCount > 0) {
    return true;
  }

  return false;
}

export async function waitForDesignComposer(page: ChromeTab): Promise<boolean> {
  if (await hasDesignComposer(page)) {
    return true;
  }

  const deadline = Date.now() + DESIGN_COMPOSER_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    await setTimeout(DESIGN_COMPOSER_POLL_MILLISECONDS);

    if (await hasDesignComposer(page)) {
      return true;
    }
  }

  return false;
}

export async function openProjectPage(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  const openProjectId = pickProjectId(page.url());

  if (openProjectId == projectId) {
    return;
  }

  await page.goto(getDesignProjectUrl(projectId));
}

export async function assertProjectIdle(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  // One tab can see only its own stop control, not a turn in another tab.
  const openProjectId = pickProjectId(page.url());

  if (openProjectId != projectId) {
    return;
  }

  const stopCount = await page.count(STOP_CONTROL);

  if (stopCount == 0) {
    return;
  }

  throw new Error(
    `${DESIGN_LABEL} project ${projectId} is running a turn — wait for it to finish and retry.`,
  );
}

export async function reloadOpenProject(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  const openProjectId = pickProjectId(page.url());

  if (openProjectId != projectId) {
    return;
  }

  await page.goto(page.url());
}

export async function waitForDesignProjectId(
  page: ChromeTab,
): Promise<string | null> {
  const openProjectId = pickProjectId(page.url());

  if (openProjectId != null) {
    return openProjectId;
  }

  const deadline = Date.now() + DESIGN_PROJECT_URL_WAIT_MILLISECONDS;

  while (Date.now() < deadline) {
    await setTimeout(DESIGN_TURN_POLL_MILLISECONDS);

    const projectId = pickProjectId(page.url());

    if (projectId != null) {
      return projectId;
    }
  }

  return null;
}
