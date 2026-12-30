// Creates and renames a project by clicking on the ChatGPT projects page.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findProjectId, listProjects, waitForProjectChange } from "./api.ts";

export async function createProject(
  page: ChromeTab,
  projectName: string,
): Promise<void> {
  // The add button is on the projects page, and it appears after the sidebar item is hovered.
  await page.goto("https://chatgpt.com/projects");
  await page.hover('[data-testid="sidebar-item-projects"]');
  await waitForProjectsPage(page);

  const earlierProjects = await listProjects(page);
  const earlierProjectIds = earlierProjects.map(function toId(project) {
    return project.id;
  });

  const opened = await page.clickFirst([
    'button[aria-label="Add new project"]',
    'button[aria-label="New project"]',
  ]);
  let openedMenu = opened;

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "Add new project");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "New project");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "Create project");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const openedSidebarMenu = await page.evaluate(
      clickNamedControl,
      "Project sidebar options",
    );

    if (openedSidebarMenu == true) {
      await setTimeout(300);

      const clicked = await page.evaluate(clickNamedControl, "New project");

      openedMenu = clicked == true;
    }
  }

  if (openedMenu == false) {
    const clicked = await page.evaluate(clickNamedControl, "Create");

    openedMenu = clicked == true;
  }

  if (openedMenu == false) {
    const projectControls = await page.evaluate(getProjectControls);

    throw new Error(
      `Could not find the new ChatGPT project button. ${projectControls}`,
    );
  }

  const didFill = await fillVisibleField(
    page,
    ['input[name="project-name"]'],
    projectName,
  );

  if (didFill == false) {
    throw new Error("ChatGPT project name field was not found.");
  }

  // Playwright's fill can leave the React field unchanged, so the submit stays disabled.
  await page.evaluate(commitProjectName, projectName);

  let saved = false;
  let attempt = 0;

  // The submit button stays disabled until the name is accepted.
  while (attempt < 10 && saved == false) {
    saved = await page.evaluate(clickEnabledProjectButton, "Create project");

    if (saved) {
      break;
    }

    await setTimeout(250);
    attempt += 1;
  }

  if (saved == false) {
    throw new Error("Could not create the ChatGPT project.");
  }

  // An older project can have the same name, so only a new id counts.
  const isCreated = await waitForProjectChange(
    page,
    function hasNewProject(projects) {
      return projects.some(function isNewProject(project) {
        const isOlder = earlierProjectIds.includes(project.id);

        return project.name == projectName && isOlder == false;
      });
    },
  );

  if (isCreated == false) {
    throw new Error(`ChatGPT did not confirm the new project ${projectName}.`);
  }
}

export async function renameProject(
  page: ChromeTab,
  project: string,
  nextName: string,
): Promise<void> {
  await page.goto("https://chatgpt.com/projects");
  await waitForProjectsPage(page);
  await page.fill(['input[placeholder="Search projects"]'], project);

  const opened = await openProjectActions(page, project);

  if (opened == false) {
    throw new Error(`Could not find the ChatGPT project ${project}.`);
  }

  const projectId = await findProjectId(page, project);

  const settings = await page.clickText("Project settings");

  if (settings == false) {
    throw new Error("Could not open ChatGPT project settings.");
  }

  const didFill = await fillVisibleField(
    page,
    ['input[aria-label="Project name"]', 'input[name="project-name"]'],
    nextName,
  );

  if (didFill == false) {
    throw new Error("ChatGPT project name field was not found.");
  }

  const saved = await page.clickText("Save");

  if (saved == false) {
    throw new Error("Could not save the ChatGPT project name.");
  }

  const isRenamed = await waitForProjectChange(
    page,
    function hasNextName(projects) {
      return projects.some(function isRenamedProject(listedProject) {
        return listedProject.id == projectId && listedProject.name == nextName;
      });
    },
  );

  if (isRenamed == false) {
    throw new Error(`ChatGPT did not confirm the new name of ${project}.`);
  }
}

function commitProjectName(projectName: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const field = document.querySelector('input[name="project-name"]');

  if (field instanceof HTMLInputElement == false) {
    return false;
  }

  const prototype = Object.getPrototypeOf(field);
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  const setNativeField = descriptor?.set;

  if (setNativeField == null) {
    field.value = projectName;
  } else {
    setNativeField.call(field, projectName);
  }

  field.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      data: projectName,
      inputType: "insertText",
    }),
  );
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.blur();

  return true;
}

function clickEnabledProjectButton(label: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const namedControls = document.querySelectorAll("button");
  let controlName = "";

  for (const namedControl of namedControls) {
    if (namedControl instanceof HTMLButtonElement == false) {
      continue;
    }

    if (namedControl.disabled) {
      continue;
    }

    controlName = namedControl.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = namedControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName != label) {
      continue;
    }

    namedControl.click();

    return true;
  }

  return false;
}

async function fillVisibleField(
  page: ChromeTab,
  selectors: readonly string[],
  typedWords: string,
): Promise<boolean> {
  let attempt = 0;
  let filled = false;

  while (attempt < 20) {
    filled = await page.fill(selectors, typedWords);

    if (filled) {
      return true;
    }

    await setTimeout(250);
    attempt += 1;
  }

  return false;
}

async function openProjectActions(
  page: ChromeTab,
  project: string,
): Promise<boolean> {
  // The projects table mounts rows after the page paints, and a long list
  // keeps the rest out of the DOM until the search box filters them in.
  const label = `Project actions for ${project}`;
  let attempt = 0;
  let opened = false;

  while (attempt < 20) {
    opened = await page.evaluate(clickNamedControl, label);

    if (opened == true) {
      return true;
    }

    await setTimeout(250);
    attempt += 1;
  }

  return false;
}

function clickNamedControl(label: string): boolean {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const namedControls = document.querySelectorAll("button, a");
  let controlName = "";

  for (const namedControl of namedControls) {
    controlName = namedControl.getAttribute("aria-label") ?? "";

    const isControlNameBlank = controlName.length == 0;

    if (isControlNameBlank) {
      controlName = namedControl.textContent ?? "";
    }

    controlName = controlName.replaceAll("\n", " ").trim();

    if (controlName != label) {
      continue;
    }

    if (namedControl instanceof HTMLElement) {
      namedControl.click();
    }

    return true;
  }

  return false;
}

function getProjectControls(): string {
  const projectButtons = document.querySelectorAll("button");
  let controlNotes = location.pathname;
  let buttonName = "";
  let notedCount = 0;
  let noisy = false;

  for (const projectButton of projectButtons) {
    if (notedCount == 15) {
      break;
    }

    buttonName = projectButton.getAttribute("aria-label") ?? "";
    buttonName = buttonName.replaceAll("\n", " ").trim();
    noisy = buttonName.includes("Start new chat");

    if (noisy == false) {
      noisy = buttonName.includes("Project actions");
    }

    if (noisy == false) {
      noisy = buttonName.includes("Pin project");
    }

    if (noisy == false) {
      noisy = buttonName.includes("Toggle project");
    }

    if (noisy) {
      continue;
    }

    const isButtonNameBlank = buttonName.length == 0;

    if (isButtonNameBlank) {
      buttonName = (projectButton.textContent ?? "")
        .replaceAll("\n", " ")
        .trim();
    }

    const isButtonNameStillBlank = buttonName.length == 0;

    if (isButtonNameStillBlank) {
      buttonName = "(blank)";
    }

    controlNotes += ` [${buttonName.slice(0, 40)}]`;
    notedCount += 1;
  }

  return controlNotes;
}

async function waitForProjectsPage(page: ChromeTab): Promise<void> {
  let attempt = 0;
  let projectControls = "";

  while (attempt < 20) {
    projectControls = await page.evaluate(getProjectControls);

    if (projectControls.includes("Create")) {
      return;
    }

    if (projectControls.includes("Project actions")) {
      return;
    }

    await setTimeout(250);
    attempt += 1;
  }
}
