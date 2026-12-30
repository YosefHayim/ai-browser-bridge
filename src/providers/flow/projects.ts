// Lists, opens, renames and deletes Flow projects.

import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { collapsePageWords } from "@/providers/shared/page-text.ts";
import {
  clickFlowControl,
  clickFlowDelete,
  openProjectMenu,
  submitFlowRename,
} from "./controls.ts";
import { FLOW_HOME_URL, parseProjectId } from "./media-address.ts";

export const FLOW_LIBRARY_WAIT_MILLISECONDS = 8_000;
const deleteSettleMilliseconds = 1_500;
const deletedProjectAttempts = 3;

interface FlowProject {
  id: string;
  title: string;
  url: string;
}

interface FlowProjectLink {
  href: string;
  title: string;
}

async function waitForProjectLinks(
  page: ChromeTab,
  isLiveFlow: boolean,
): Promise<FlowProjectLink[] | null> {
  // Flow home paints the project cards after the page has loaded.
  const deadline = Date.now() + 8_000;
  let projectLinks = await page.evaluate(listProjectLinks);

  while (isLiveFlow && Date.now() < deadline) {
    const hasProjects = projectLinks != null && projectLinks.length > 0;

    if (hasProjects) {
      break;
    }

    await setTimeout(250);
    projectLinks = await page.evaluate(listProjectLinks);
  }

  return projectLinks;
}

export async function openFirstProject(page: ChromeTab): Promise<boolean> {
  if (page.url().includes("/project/")) {
    return false;
  }

  const projectLinks = await page.evaluate(listProjectLinks);

  if (projectLinks == null || projectLinks.length == 0) {
    return false;
  }

  const firstProject = projectLinks[0];

  if (firstProject == null || firstProject.href.length == 0) {
    return false;
  }

  const address = new URL(firstProject.href, page.url()).href;

  await page.goto(address);

  return true;
}

export async function listProjects(page: ChromeTab): Promise<FlowProject[]> {
  const startedAddress = page.url();
  const isLiveFlow = startedAddress.includes("flow.google.com");
  const isOnProject = startedAddress.includes("/project/");
  const isGridNeeded = isLiveFlow && isOnProject;

  // A project page shows only its own sidebar links; the project grid lives on Flow home.
  if (isGridNeeded) {
    await page.goto(FLOW_HOME_URL);
  }

  let projectLinks: FlowProjectLink[] | null = null;

  try {
    projectLinks = await waitForProjectLinks(page, isLiveFlow);
  } finally {
    if (isGridNeeded) {
      await page.goto(startedAddress);
    }
  }

  if (projectLinks == null) {
    throw new Error("Flow project list is missing.");
  }

  const projects: FlowProject[] = [];
  const seenIds = new Set<string>();

  for (const projectLink of projectLinks) {
    const projectId = parseProjectId(projectLink.href);
    const isDuplicate = seenIds.has(projectId);
    const isSkipped = projectId.length == 0 || isDuplicate;

    if (isSkipped) {
      continue;
    }

    seenIds.add(projectId);

    let title = collapsePageWords(projectLink.title);

    if (title.length == 0) {
      title = projectId;
    }

    projects.push({
      id: projectId,
      title,
      url: `https://flow.google.com/project/${projectId}`,
    });
  }

  return projects;
}

export async function renameProject(
  page: ChromeTab,
  nextName: string,
): Promise<void> {
  requireOpenProjectId(page);

  await openProjectMenu(page);
  await clickFlowControl(page, "Rename");
  await submitFlowRename(page, nextName);
}

export async function deleteProject(page: ChromeTab): Promise<void> {
  const projectId = requireOpenProjectId(page);
  const earlierProjects = await listProjects(page);
  const earlierProjectIds = earlierProjects.map(function toId(project) {
    return project.id;
  });

  await openProjectMenu(page);
  await clickFlowDelete(page, "Delete");

  // Flow sends the delete after the click, and leaving the page could stop it.
  await setTimeout(deleteSettleMilliseconds);

  const isProjectGone = await waitForProjectToLeave(
    page,
    projectId,
    earlierProjectIds,
  );

  if (isProjectGone == false) {
    throw new Error(
      "Flow did not confirm that the project was deleted. Look in Flow before you repeat it.",
    );
  }
}

// A list that is empty or half loaded proves nothing, so the project has to be
// in the earlier list, and all the others have to be in the new one.
async function waitForProjectToLeave(
  page: ChromeTab,
  projectId: string,
  earlierProjectIds: string[],
): Promise<boolean> {
  if (earlierProjectIds.includes(projectId) == false) {
    return false;
  }

  let attempt = 0;

  while (attempt < deletedProjectAttempts) {
    await page.goto(FLOW_HOME_URL);

    const projects = await listProjects(page);
    const listedIds = projects.map(function toId(project) {
      return project.id;
    });
    const missingIds = earlierProjectIds.filter(function isMissing(earlierId) {
      return listedIds.includes(earlierId) == false;
    });

    if (missingIds.length == 1 && missingIds[0] == projectId) {
      return true;
    }

    await setTimeout(deleteSettleMilliseconds);
    attempt += 1;
  }

  return false;
}

// Flow's home page has menus too, and they belong to projects nobody named.
function requireOpenProjectId(page: ChromeTab): string {
  const projectId = parseProjectId(page.url());

  if (projectId.length == 0) {
    throw new Error("Open the project in Flow first. Nothing was changed.");
  }

  return projectId;
}

function listProjectLinks(): FlowProjectLink[] | null {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const links = document.querySelectorAll('a[href*="/project/"]');
  const editor = document.querySelector('[data-slate-editor="true"]');
  const onFlow =
    location.hostname == "flow.google.com" ||
    location.pathname.includes("/fx/tools/flow");
  const isStudioMissing =
    links.length == 0 && editor == null && onFlow == false;

  if (isStudioMissing) {
    return null;
  }

  const projectLinks: FlowProjectLink[] = [];

  for (const link of links) {
    // The sidebar links back to the open project, and the account link carries it in its return address.
    const isSidebarLink =
      link.closest("nav, aside, [role='navigation']") != null;
    const isOtherSite =
      link instanceof HTMLAnchorElement && link.hostname != location.hostname;

    if (isSidebarLink || isOtherSite) {
      continue;
    }

    // A project card keeps its name beside the link, not inside it.
    const card = link.closest("flow-project-card");
    const cardTitle = card?.querySelector(".project-title-text")?.textContent;
    const href = link.getAttribute("href") ?? "";
    let title = link.textContent ?? "";

    if (cardTitle != null) {
      title = cardTitle;
    }

    projectLinks.push({ href, title });
  }

  return projectLinks;
}
