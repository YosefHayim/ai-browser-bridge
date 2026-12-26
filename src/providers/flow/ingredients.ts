// Lists, removes and clears the ingredients in the Flow composer.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createClipUrl, parseClipId } from "./media-address.ts";
import {
  FLOW_LIBRARY_WAIT_MILLISECONDS,
  openFirstProject,
} from "./projects.ts";

const ingredientRemoveSelector = '[data-bridge-ingredient-remove="1"]';
const ingredientSettleMilliseconds = 300;
const clearIngredientLimit = 20;

interface FlowIngredient {
  id: string;
  url: string;
  index: number;
}

export async function listIngredients(
  page: ChromeTab,
): Promise<FlowIngredient[]> {
  const startedAddress = page.url();
  let mediaUrls = await page.evaluate(listIngredientMediaUrls);
  let hasOpenedFirstProject = false;

  if (mediaUrls == null && page.url().includes("flow.google.com")) {
    const deadline = Date.now() + FLOW_LIBRARY_WAIT_MILLISECONDS;

    while (mediaUrls == null && Date.now() < deadline) {
      if (
        hasOpenedFirstProject == false &&
        page.url().includes("/project/") == false
      ) {
        hasOpenedFirstProject = await openFirstProject(page);
      }

      await setTimeout(300);
      mediaUrls = await page.evaluate(listIngredientMediaUrls);
    }
  }

  if (mediaUrls == null && hasOpenedFirstProject == false) {
    hasOpenedFirstProject = await openFirstProject(page);

    if (hasOpenedFirstProject) {
      mediaUrls = await page.evaluate(listIngredientMediaUrls);
    }
  }

  if (mediaUrls == null) {
    if (hasOpenedFirstProject) {
      await page.goto(startedAddress);
    }

    throw new Error("Flow ingredient list is missing.");
  }

  const ingredients: FlowIngredient[] = [];
  const seenIds = new Set<string>();
  let mediaIndex = 0;

  for (const mediaUrl of mediaUrls) {
    const ingredientId = parseClipId(mediaUrl);
    const isDuplicate = seenIds.has(ingredientId);
    const isSkipped = ingredientId.length == 0 || isDuplicate;

    if (isSkipped == false) {
      seenIds.add(ingredientId);
      ingredients.push({
        id: ingredientId,
        url: createClipUrl(ingredientId),
        index: mediaIndex,
      });
    }

    mediaIndex += 1;
  }

  if (hasOpenedFirstProject) {
    await page.goto(startedAddress);
  }

  return ingredients;
}

export async function removeIngredient(
  page: ChromeTab,
  ingredientId: string,
): Promise<void> {
  const tagged = await page.evaluate(tagIngredientRemove, ingredientId);

  if (tagged != true) {
    throw new Error(`Flow ingredient not found: ${ingredientId}`);
  }

  const clicked = await page.clickFirst([ingredientRemoveSelector]);

  if (clicked == false) {
    throw new Error(`Flow ingredient not found: ${ingredientId}`);
  }
}

export async function clearIngredients(page: ChromeTab): Promise<number> {
  let removed = 0;
  let guard = 0;

  while (guard < clearIngredientLimit) {
    const ingredients = await listIngredients(page);
    const firstIngredient = ingredients[0];

    if (firstIngredient == null) {
      break;
    }

    await removeIngredient(page, firstIngredient.id);
    removed += 1;
    guard += 1;
    await setTimeout(ingredientSettleMilliseconds);
  }

  return removed;
}

function listIngredientMediaUrls(): string[] | null {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const promptBox = document.querySelector("flow-base-prompt-box");

  if (promptBox != null) {
    const promptImages = promptBox.querySelectorAll("img");
    const promptUrls: string[] = [];

    for (const promptImage of promptImages) {
      const promptUrl = promptImage.getAttribute("src") ?? "";

      if (promptUrl.length == 0) {
        continue;
      }

      promptUrls.push(promptUrl);
    }

    return promptUrls;
  }

  let root = document.querySelector('[data-slate-editor="true"]');

  if (root == null) {
    return null;
  }

  let climbed = 0;
  let parent = root.parentElement;

  // Six parents up from the Slate editor is the ingredient strip.
  while (climbed < 6 && parent != null) {
    root = parent;
    parent = root.parentElement;
    climbed += 1;
  }

  const images = root.querySelectorAll("img");
  const mediaUrls: string[] = [];
  let alt = "";
  let imageUrl = "";

  for (const image of images) {
    alt = image.getAttribute("alt") ?? "";

    if (alt.toLowerCase().includes("in your collection") == false) {
      continue;
    }

    imageUrl = image.getAttribute("src") ?? "";
    mediaUrls.push(imageUrl);
  }

  return mediaUrls;
}

function tagIngredientRemove(ingredientId: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let root = document.querySelector('[data-slate-editor="true"]');

  if (root == null) {
    return false;
  }

  let climbed = 0;
  let parent = root.parentElement;

  // Six parents up from the Slate editor is the ingredient strip.
  while (climbed < 6 && parent != null) {
    root = parent;
    parent = root.parentElement;
    climbed += 1;
  }

  const images = root.querySelectorAll("img");
  let image: Element | null = null;
  let alt = "";
  let imageUrl = "";

  for (const candidate of images) {
    alt = candidate.getAttribute("alt") ?? "";
    imageUrl = candidate.getAttribute("src") ?? "";

    if (alt.toLowerCase().includes("in your collection") == false) {
      continue;
    }

    if (imageUrl.includes(ingredientId) == false) {
      continue;
    }

    image = candidate;
    break;
  }

  if (image == null) {
    return false;
  }

  let tile: Element | null = image;
  let tileClimbed = 0;

  while (tileClimbed < 4 && tile.parentElement != null) {
    tile = tile.parentElement;
    tileClimbed += 1;
  }

  const oldMarks = root.querySelectorAll("[data-bridge-ingredient-remove]");

  for (const oldMark of oldMarks) {
    oldMark.removeAttribute("data-bridge-ingredient-remove");
  }

  const buttons = tile.querySelectorAll('button, [role="button"]');
  let buttonLabel = "";

  for (const button of buttons) {
    buttonLabel = button.textContent ?? "";

    if (buttonLabel.toLowerCase().includes("cancel") == false) {
      continue;
    }

    button.setAttribute("data-bridge-ingredient-remove", "1");

    return true;
  }

  return false;
}
