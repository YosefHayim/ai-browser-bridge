// Deletes a ChatGPT project from the projects page.
// Search finds the row, the actions menu opens Delete, and the dialog confirms it.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { listProjects, requireProjectId, waitForProjectChange } from "./api.ts";

const projectsAddress = "https://chatgpt.com/projects";
const projectMenuAttempts = 20;
const confirmWindowAttempts = 20;
const projectMenuPauseMilliseconds = 250;

export async function deleteProject(
  page: ChromeTab,
  projectName: string,
): Promise<void> {
  const trimmedName = projectName.trim();
  const isNameBlank = trimmedName.length == 0;

  if (isNameBlank) {
    throw new Error("Pass the project name.");
  }

  await page.goto(projectsAddress);
  await page.fill(['input[placeholder="Search projects"]'], trimmedName);

  const menuLabel = `Project actions for ${trimmedName}`;
  let attempt = 0;
  let opened = false;

  // The projects table mounts after the page paints, and search filters a long list.
  while (attempt < projectMenuAttempts) {
    opened = await page.evaluate(clickNamedControl, menuLabel);

    if (opened == true) {
      break;
    }

    attempt += 1;

    if (attempt < projectMenuAttempts) {
      await setTimeout(projectMenuPauseMilliseconds);
    }
  }

  const isProjectMissing = opened == false;

  if (isProjectMissing) {
    throw new Error(`No project ${trimmedName}.`);
  }

  const earlierProjects = await listProjects(page);
  const projectId = requireProjectId(earlierProjects, trimmedName);

  const choseDelete = await page.clickText("Delete project");
  const isDeleteMissing = choseDelete == false;

  if (isDeleteMissing) {
    throw new Error(`No project ${trimmedName}.`);
  }

  const confirmed = await waitAndConfirmDelete(page);

  if (confirmed == false) {
    throw new Error(`Could not delete project ${trimmedName}.`);
  }

  // A list that is empty or half loaded proves nothing, so all the other
  // projects have to be in it.
  const isDeleted = await waitForProjectChange(
    page,
    function isOnlyThisProjectGone(projects) {
      const listedIds = projects.map(function toId(project) {
        return project.id;
      });
      const missingProjects = earlierProjects.filter(
        function isMissing(earlierProject) {
          return listedIds.includes(earlierProject.id) == false;
        },
      );

      return missingProjects.length == 1 && missingProjects[0]?.id == projectId;
    },
  );

  if (isDeleted == false) {
    throw new Error(
      `ChatGPT did not confirm that the project ${trimmedName} was deleted.`,
    );
  }
}

async function waitAndConfirmDelete(page: ChromeTab): Promise<boolean> {
  let attempt = 0;

  while (attempt < confirmWindowAttempts) {
    const confirmed = await page.evaluate(clickDialogDelete);

    if (confirmed) {
      return true;
    }

    await setTimeout(projectMenuPauseMilliseconds);
    attempt += 1;
  }

  return false;
}

function clickNamedControl(label: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const namedControls = document.querySelectorAll("button, a");

  for (const namedControl of namedControls) {
    let controlName = namedControl.getAttribute("aria-label") ?? "";
    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = namedControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName != label) {
      continue;
    }

    if (namedControl instanceof HTMLElement == false) {
      continue;
    }

    namedControl.click();

    return true;
  }

  return false;
}

function clickDialogDelete(): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const dialogs = document.querySelectorAll('[role="dialog"]');

  for (const dialog of dialogs) {
    const buttons = dialog.querySelectorAll("button");

    for (const button of buttons) {
      let buttonName = button.getAttribute("aria-label") ?? "";
      const isButtonNameBlank = buttonName.length == 0;

      if (isButtonNameBlank) {
        buttonName = button.textContent ?? "";
      }

      buttonName = buttonName.replaceAll("\n", " ").trim();

      const isDeleteButton = buttonName.startsWith("Delete");

      if (isDeleteButton == false) {
        continue;
      }

      if (button instanceof HTMLElement == false) {
        continue;
      }

      button.click();

      return true;
    }
  }

  return false;
}
