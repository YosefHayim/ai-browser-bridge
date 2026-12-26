// Makes a clip: checks the input, attaches the start image, types the prompt and creates.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { type FlowClip, listClips } from "./clips.ts";
import {
  attachStartImage,
  closeFlowPicker,
  isFramesComposerShown,
  isStartFrameShown,
  openFramesMode,
} from "./frames.ts";
import { generateFromPromptBox, isFlowPromptShown } from "./prompt-box.ts";
import { waitForFreshClip } from "./wait-for-clip.ts";

const createButtonSelector = 'button:has-text("Create"):not([aria-haspopup])';
const promptSelectors = [
  '[data-slate-editor="true"]',
  '[role="textbox"][contenteditable="true"]',
];
const attachAttempts = 2;

export async function generateClip(
  page: ChromeTab,
  prompt: string,
  startImagePath: string,
): Promise<FlowClip> {
  const isPromptBlank = prompt.trim().length == 0;
  const isStartImageBlank = startImagePath.trim().length == 0;

  if (isPromptBlank || isStartImageBlank) {
    throw new Error("Flow generate needs a prompt and a start image.");
  }

  // The new prompt box shows Start and End slots in its own Frames mode, so
  // its presence wins over the older Frames composer check.
  const isPromptBoxShown = await page.evaluate(isFlowPromptShown);
  const framesReady = await page.evaluate(isFramesComposerShown);

  if (isPromptBoxShown || framesReady == false) {
    return await generateFromPromptBox(page, prompt, startImagePath);
  }

  await openFramesMode(page);
  await closeFlowPicker(page);

  const knownClips = await listClips(page);
  const knownIds: string[] = [];

  for (const knownClip of knownClips) {
    knownIds.push(knownClip.id);
  }

  let attached = false;
  let attempt = 0;

  while (attempt < attachAttempts && attached == false) {
    try {
      await attachStartImage(page, startImagePath);
      attached = await page.evaluate(isStartFrameShown);
    } catch {
      attached = false;
    }

    if (attached == false) {
      await closeFlowPicker(page);
    }

    attempt += 1;
  }

  if (attached == false) {
    throw new Error(
      "Flow: the Start frame did not attach after retries; aborting before generation.",
    );
  }

  const filled = await page.fill(promptSelectors, prompt);

  if (filled == false) {
    throw new Error("Flow: prompt input not found.");
  }

  const created = await page.clickFirst([createButtonSelector]);

  if (created == false) {
    throw new Error("Flow: could not find the Create button.");
  }

  return await waitForFreshClip(page, knownIds);
}
