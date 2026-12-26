// Creates a Design project, either blank or from a first prompt on the home composer.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  attachDesignFiles,
  chooseDesignTemplate,
} from "@/providers/design/composer.ts";
import { waitForDesignReply } from "@/providers/design/messages.ts";
import {
  HOME_COMPOSER,
  waitForDesignComposer,
  waitForDesignProjectId,
} from "@/providers/design/page.ts";
import { getProject } from "@/providers/design/projects.ts";
import {
  DESIGN_HOME_URL,
  DESIGN_LABEL,
  pickStringField,
  postDesign,
} from "@/providers/design/service.ts";
import type {
  DesignProject,
  DesignProjectRequest,
} from "@/providers/design/types.ts";

const HOME_SEND = '[data-testid="home-composer-send"]';

export async function createProject(
  page: ChromeTab,
  projectName: string,
  prompt?: string,
  request?: DesignProjectRequest,
): Promise<DesignProject> {
  if (prompt == null || prompt.length == 0) {
    const hasTemplate =
      request?.template != null && request.template.length > 0;

    if (hasTemplate) {
      throw new Error(
        `${DESIGN_LABEL}: a template needs a prompt — templates start a first turn.`,
      );
    }

    return await createBlankProject(page, projectName);
  }

  return await createProjectFromPrompt(page, projectName, prompt, request);
}

async function createBlankProject(
  page: ChromeTab,
  projectName: string,
): Promise<DesignProject> {
  const created = await postDesign(page, "CreateProject", {
    name: projectName,
  });
  const projectId = pickStringField(created["projectId"]);

  if (projectId == null || projectId.length == 0) {
    throw new Error(
      `${DESIGN_LABEL} CreateProject: unexpected reply shape (no project).`,
    );
  }

  return await getProject(page, projectId);
}

async function createProjectFromPrompt(
  page: ChromeTab,
  projectName: string,
  prompt: string,
  request?: DesignProjectRequest,
): Promise<DesignProject> {
  await page.goto(DESIGN_HOME_URL);

  const hasComposer = await waitForDesignComposer(page);

  if (hasComposer == false) {
    throw new Error(`${DESIGN_LABEL}: the home composer was not found.`);
  }

  const template = request?.template;

  if (template != null && template.length > 0) {
    await chooseDesignTemplate(page, template);
  }

  await attachDesignFiles(page, request?.filePaths);

  const didFill = await page.fill([HOME_COMPOSER], prompt);

  if (didFill == false) {
    throw new Error(`${DESIGN_LABEL}: the home composer was not found.`);
  }

  const didSend = await page.clickFirst([HOME_SEND]);

  if (didSend == false) {
    throw new Error(`${DESIGN_LABEL}: the home send control was not found.`);
  }

  const projectId = await waitForDesignProjectId(page);

  if (projectId == null) {
    throw new Error(`${DESIGN_LABEL}: the new project did not open.`);
  }

  const waitMilliseconds = request?.waitMilliseconds ?? 0;

  if (waitMilliseconds > 0) {
    await waitForDesignReply(page, projectId, null, 0, waitMilliseconds);
  }

  // The home composer opens the project. Its generated name is replaced when the URL is ready.
  await postDesign(page, "UpdateProject", { projectId, name: projectName });

  const project = await getProject(page, projectId);
  const hasRequestedName = project.name == projectName;

  if (hasRequestedName == false) {
    throw new Error(
      `${DESIGN_LABEL}: project ${projectId} kept its generated name instead of "${projectName}".`,
    );
  }

  return project;
}
