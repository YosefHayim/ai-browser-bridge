// Sets up a message before it is sent: picks a home template and attaches files.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findDesignLabel } from "@/providers/design/labels.ts";
import { DESIGN_LABEL } from "@/providers/design/service.ts";

const IMPORT_BUTTON = '[data-testid="composer-import-button"]';
const ATTACH_FILE_BUTTON = '[role="menu"] button:has-text("Attach file")';
const ATTACH_BUTTON = 'button[aria-label^="Attach"]';
const DESIGN_FILE_FIELD = 'input[type="file"]';

export const DESIGN_TEMPLATES = [
  "Blank",
  "Mobile app design",
  "Slides",
  "Document",
  "Wireframe",
  "Animation",
  "UI mockups",
  "Résumé",
  "3D object",
  "Research",
  "HTML email",
  "Color + type pairing",
  "Diagram",
  "Flier",
] as const;

function clickDesignTemplate(templateName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const buttons = document.querySelectorAll("button[aria-pressed][aria-label]");
  let buttonLabel = "";

  for (const button of buttons) {
    buttonLabel = button.getAttribute("aria-label") ?? "";

    if (buttonLabel.toLowerCase() != templateName.toLowerCase()) {
      continue;
    }

    if (button.getAttribute("aria-pressed") == "true") {
      return true;
    }

    if (button instanceof HTMLElement) {
      button.click();
    }

    return true;
  }

  return false;
}

export async function chooseDesignTemplate(
  page: ChromeTab,
  templateName: string,
): Promise<void> {
  const template = findDesignLabel(templateName, DESIGN_TEMPLATES);

  if (template == null) {
    throw new Error(
      `${DESIGN_LABEL}: no template matches "${templateName}". Templates: ${DESIGN_TEMPLATES.join(", ")}`,
    );
  }

  const clicked = await page.evaluate(clickDesignTemplate, template);

  if (clicked == true) {
    return;
  }

  throw new Error(
    `${DESIGN_LABEL}: the "${template}" template is not on the home tray.`,
  );
}

export async function attachDesignFiles(
  page: ChromeTab,
  filePaths: readonly string[] | undefined,
): Promise<void> {
  if (filePaths == null || filePaths.length == 0) {
    return;
  }

  const importCount = await page.count(IMPORT_BUTTON);

  if (importCount > 0) {
    await page.clickFirst([IMPORT_BUTTON]);

    const pickedFromMenu = await page.pickFiles?.(
      [ATTACH_FILE_BUTTON],
      filePaths,
    );

    if (pickedFromMenu == true) {
      return;
    }
  }

  const picked = await page.pickFiles?.([ATTACH_BUTTON], filePaths);

  if (picked == true) {
    return;
  }

  const filled = await page.setInputFiles(DESIGN_FILE_FIELD, filePaths);

  if (filled) {
    return;
  }

  throw new Error(`${DESIGN_LABEL}: the file chooser was not found.`);
}
