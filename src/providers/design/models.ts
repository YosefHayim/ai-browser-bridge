// Reads the model catalog and picks a model and effort in the page's model menu.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { DESIGN_TEMPLATES } from "@/providers/design/composer.ts";
import {
  findDesignLabel,
  getPlainDesignLabel,
} from "@/providers/design/labels.ts";
import {
  getDesignModelLabel,
  waitForDesignComposer,
} from "@/providers/design/page.ts";
import { listDesignSystems } from "@/providers/design/projects.ts";
import {
  DESIGN_LABEL,
  isPlainObject,
  pickStringField,
  postDesign,
} from "@/providers/design/service.ts";
import type { DesignCatalog, DesignModel } from "@/providers/design/types.ts";

const MODEL_CONTROL = '[data-testid="model-selector-button"]';
const MODEL_TITLE_CONTROL = 'button[title="Change model"]';
const CONFIRM_CONTROL = '[data-testid="confirm-dialog-confirm"]';

export async function getCatalog(page: ChromeTab): Promise<DesignCatalog> {
  const models = await listDesignModels(page);
  const designSystems = await listDesignSystems(page);

  return { templates: DESIGN_TEMPLATES, models, designSystems };
}

export async function chooseModel(
  page: ChromeTab,
  modelName: string,
  effort?: string,
): Promise<string> {
  const wanted = await getPresetLabel(page, modelName);

  await requireModelMenu(page);
  await requireModelPick(page, wanted);
  await confirmModelSwitch(page);

  if (effort != null && effort.length > 0) {
    await pickEffort(page, effort);
  }

  const shownModel = (await page.evaluate(getDesignModelLabel)).trim();

  if (shownModel.length == 0) {
    return wanted;
  }

  return shownModel;
}

function listDesignMenuLabels(): string[] {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const labels: string[] = [];
  const menuNodes = document.querySelectorAll(
    '[role="menu"] [role^="menuitem"]',
  );
  let firstLine = "";

  for (const menuNode of menuNodes) {
    const spacedWords = menuNode.textContent ?? "";

    firstLine = "";

    for (const character of spacedWords) {
      if (character == "\n" || character == "\r") {
        break;
      }

      firstLine += character;
    }

    const trimmedLine = firstLine.trim();

    if (trimmedLine.length == 0) {
      continue;
    }

    labels.push(trimmedLine);
  }

  return labels;
}

function pickEffortNames(presetFields: Record<string, unknown>): string[] {
  const listedEfforts = presetFields["effortOptions"];
  const effortNames: string[] = [];

  if (Array.isArray(listedEfforts) == false) {
    return effortNames;
  }

  for (const effortOption of listedEfforts) {
    if (isPlainObject(effortOption) == false) {
      continue;
    }

    const effortName = pickStringField(effortOption["name"]);

    if (effortName == null || effortName.length == 0) {
      continue;
    }

    effortNames.push(effortName);
  }

  return effortNames;
}

function pickDesignModel(
  presetFields: Record<string, unknown>,
  defaultPresetId: string | null,
): DesignModel | null {
  const id = pickStringField(presetFields["id"]);

  if (id == null || id.length == 0) {
    return null;
  }

  const labelWords = pickStringField(presetFields["label"]);
  let label = id;

  if (labelWords != null && labelWords.length > 0) {
    label = labelWords;
  }

  return {
    id,
    label,
    description: pickStringField(presetFields["description"]),
    efforts: pickEffortNames(presetFields),
    isDefault: id == defaultPresetId,
  };
}

async function listDesignModels(page: ChromeTab): Promise<DesignModel[]> {
  const reply = await postDesign(page, "GetMe", {});
  const listed = reply["modelPresets"];
  const models: DesignModel[] = [];
  const defaultPresetId = pickStringField(reply["defaultModelId"]);

  if (Array.isArray(listed) == false) {
    return models;
  }

  for (const presetWire of listed) {
    if (isPlainObject(presetWire) == false) {
      continue;
    }

    const designModel = pickDesignModel(presetWire, defaultPresetId);

    if (designModel == null) {
      continue;
    }

    models.push(designModel);
  }

  return models;
}

async function getPresetLabel(
  page: ChromeTab,
  modelName: string,
): Promise<string> {
  // A preset id looks like "claude-opus-4-5". The menu shows "Opus 4.5".
  const isPresetId = modelName.toLowerCase().startsWith("claude-");

  if (isPresetId == false) {
    return modelName;
  }

  const models = await listDesignModels(page);
  const foldedName = modelName.toLowerCase();

  for (const designModel of models) {
    if (designModel.id.toLowerCase() == foldedName) {
      return designModel.label;
    }
  }

  return modelName;
}

async function requireModelMenu(page: ChromeTab): Promise<void> {
  await waitForDesignComposer(page);

  const selectorCount = await page.count(MODEL_CONTROL);
  const titleCount = await page.count(MODEL_TITLE_CONTROL);
  const hasKnownControl = selectorCount > 0 || titleCount > 0;

  if (hasKnownControl) {
    const didOpen = await page.clickFirst([MODEL_CONTROL, MODEL_TITLE_CONTROL]);

    if (didOpen) {
      return;
    }
  }

  const didClickModel = await page.evaluate(clickDesignModelControl);

  if (didClickModel == true) {
    return;
  }

  throw new Error(`${DESIGN_LABEL}: the model control was not found.`);
}

function clickDesignModelControl(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  let words = "";
  let compact = "";

  for (const button of document.querySelectorAll("button")) {
    words = button.textContent ?? "";
    compact = "";

    for (const character of words) {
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

    button.click();

    return true;
  }

  return false;
}

async function pickShownLabel(
  page: ChromeTab,
  wanted: string,
): Promise<boolean> {
  const labels = await page.evaluate(listDesignMenuLabels);
  const choosable: string[] = [];

  for (const label of labels) {
    const folded = getPlainDesignLabel(label);

    if (folded == "effort") {
      continue;
    }

    if (folded == "more models") {
      continue;
    }

    choosable.push(label);
  }

  const picked = findDesignLabel(wanted, choosable);

  if (picked == null) {
    return false;
  }

  return await page.clickText(picked);
}

async function requireModelPick(
  page: ChromeTab,
  wanted: string,
): Promise<void> {
  const didPick = await pickShownLabel(page, wanted);

  if (didPick) {
    return;
  }

  const didOpenMore = await page.clickText("More models");

  if (didOpenMore) {
    const didPickMore = await pickShownLabel(page, wanted);

    if (didPickMore) {
      return;
    }
  }

  const labels = await page.evaluate(listDesignMenuLabels);

  throw new Error(
    `${DESIGN_LABEL}: no model matches "${wanted}". Available: ${labels.join(", ")}`,
  );
}

async function confirmModelSwitch(page: ChromeTab): Promise<void> {
  const confirmCount = await page.count(CONFIRM_CONTROL);

  if (confirmCount == 0) {
    return;
  }

  await page.clickFirst([CONFIRM_CONTROL]);
}

async function pickEffort(page: ChromeTab, effort: string): Promise<void> {
  let didOpenEffort = await page.clickText("Effort");

  // Choosing a model closes the menu, so Effort is gone until it opens again.
  if (didOpenEffort == false) {
    await requireModelMenu(page);
    didOpenEffort = await page.clickText("Effort");
  }

  if (didOpenEffort == false) {
    const shownModel = (await page.evaluate(getDesignModelLabel)).trim();

    throw new Error(`${DESIGN_LABEL}: ${shownModel} has no effort levels.`);
  }

  const labels = await page.evaluate(listDesignMenuLabels);
  const picked = findDesignLabel(effort, labels);

  if (picked == null) {
    throw new Error(
      `${DESIGN_LABEL}: no effort matches "${effort}". Available: ${labels.join(", ")}`,
    );
  }

  const didPick = await page.clickText(picked);

  if (didPick == false) {
    throw new Error(
      `${DESIGN_LABEL}: no effort matches "${effort}". Available: ${labels.join(", ")}`,
    );
  }
}
