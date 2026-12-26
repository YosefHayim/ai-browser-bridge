// Lists, opens, renames, copies, stars and deletes Design projects and sets their design systems.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  getDesignProjectUrl,
  waitForDesignComposer,
} from "@/providers/design/page.ts";
import {
  DESIGN_LABEL,
  isPlainObject,
  pickBooleanField,
  pickStringField,
  postDesign,
} from "@/providers/design/service.ts";
import { pickSharing } from "@/providers/design/sharing.ts";
import type {
  DesignOpenedProject,
  DesignProject,
  DesignProjectKind,
  DesignSharing,
  DesignSystemChoice,
} from "@/providers/design/types.ts";

const PROJECT_LIST_LIMIT = 100;
const DESIGN_SYSTEM_LIMIT = 200;
const MAX_LIST_PAGES = 50;

export async function listProjects(
  page: ChromeTab,
  query?: string,
): Promise<DesignProject[]> {
  let projectQuery: string | null = null;

  if (query != null) {
    projectQuery = query;
  }

  return await listProjectsByKind(
    page,
    "projects",
    projectQuery,
    PROJECT_LIST_LIMIT,
  );
}

export async function openProject(
  page: ChromeTab,
  projectId: string,
): Promise<DesignOpenedProject> {
  const projectUrl = getDesignProjectUrl(projectId);

  await page.goto(projectUrl);

  const hasComposer = await waitForDesignComposer(page);

  if (hasComposer == false) {
    throw new Error(`${DESIGN_LABEL}: the project composer was not found.`);
  }

  return { projectId, url: page.url() };
}

export async function setDesignSystems(
  page: ChromeTab,
  projectId: string,
  designSystemIds: readonly string[],
): Promise<string[]> {
  const designSystems: Array<{ dsProjectId: string }> = [];

  for (const designSystemId of designSystemIds) {
    designSystems.push({ dsProjectId: designSystemId });
  }

  const reply = await postDesign(page, "UpdateProjectDesignSystems", {
    projectId,
    designSystems,
  });
  const listed = reply["designSystems"];
  const savedIds: string[] = [];

  if (Array.isArray(listed) == false) {
    return savedIds;
  }

  for (const designSystem of listed) {
    if (isPlainObject(designSystem) == false) {
      continue;
    }

    const savedId = pickStringField(designSystem["dsProjectId"]);

    if (savedId != null && savedId.length > 0) {
      savedIds.push(savedId);
    }
  }

  return savedIds;
}

export async function renameProject(
  page: ChromeTab,
  projectId: string,
  nextName: string,
): Promise<void> {
  await postDesign(page, "UpdateProject", {
    projectId,
    name: nextName,
  });
}

export async function duplicateProject(
  page: ChromeTab,
  projectId: string,
): Promise<string> {
  const duplicated = await postDesign(page, "DuplicateProject", {
    projectId,
  });
  const copyId = pickStringField(duplicated["projectId"]);

  if (copyId == null || copyId.length == 0) {
    throw new Error(
      `${DESIGN_LABEL} DuplicateProject: unexpected reply shape (no project).`,
    );
  }

  return copyId;
}

export async function starProject(
  page: ChromeTab,
  projectId: string,
  favorite?: boolean,
): Promise<void> {
  let isFavorite = true;

  if (favorite == false) {
    isFavorite = false;
  }

  await postDesign(page, "SetProjectFavorite", {
    projectId,
    favorite: isFavorite,
  });
}

export async function deleteProject(
  page: ChromeTab,
  projectId: string,
): Promise<void> {
  await postDesign(page, "DeleteProject", { projectId });
}

function pickProjectKind(wireType: string | null): DesignProjectKind {
  if (wireType == "PROJECT_TYPE_DESIGN_SYSTEM") {
    return "design-systems";
  }

  return "projects";
}

function pickListedProject(
  projectFields: Record<string, unknown>,
): DesignProject {
  const id = pickStringField(projectFields["projectId"]);

  if (id == null || id.length == 0) {
    throw new Error(`${DESIGN_LABEL}: a project reply had no id.`);
  }

  const nameWords = pickStringField(projectFields["name"]);
  let name = "Untitled";

  if (nameWords != null && nameWords.length > 0) {
    name = nameWords;
  }

  const sharingField = projectFields["sharing"];
  let sharing: DesignSharing | null = null;

  if (isPlainObject(sharingField)) {
    sharing = pickSharing(sharingField);
  }

  return {
    id,
    name,
    kind: pickProjectKind(pickStringField(projectFields["type"])),
    url: getDesignProjectUrl(id),
    marks: {
      viewedAt: pickStringField(projectFields["viewedAt"]),
      favorite: pickBooleanField(projectFields["isFavorite"]) == true,
      owned: pickBooleanField(projectFields["isOwned"]) == true,
      sharing,
    },
  };
}

async function listProjectsByKind(
  page: ChromeTab,
  kind: DesignProjectKind,
  query: string | null,
  limit: number,
): Promise<DesignProject[]> {
  const projects: DesignProject[] = [];
  let cursor = "";
  let pageCount = 0;

  while (pageCount < MAX_LIST_PAGES) {
    pageCount += 1;

    const callFields: Record<string, unknown> = { cursor };

    if (query != null) {
      callFields["q"] = query;
    }

    const reply = await postDesign(page, "ListProjects", callFields);
    const listed = reply["items"];

    if (listed != null && Array.isArray(listed) == false) {
      throw new Error(`${DESIGN_LABEL} ListProjects: unexpected reply shape.`);
    }

    if (Array.isArray(listed)) {
      for (const projectWire of listed) {
        if (isPlainObject(projectWire) == false) {
          throw new Error(
            `${DESIGN_LABEL} ListProjects: unexpected reply shape.`,
          );
        }

        const project = pickListedProject(projectWire);

        if (project.kind != kind) {
          continue;
        }

        projects.push(project);

        if (projects.length >= limit) {
          return projects;
        }
      }
    }

    const replyCursor = pickStringField(reply["cursor"]);

    if (replyCursor == null || replyCursor.length == 0) {
      return projects;
    }

    if (replyCursor == cursor) {
      return projects;
    }

    cursor = replyCursor;
  }

  throw new Error(
    `${DESIGN_LABEL} ListProjects had more than ${MAX_LIST_PAGES} pages.`,
  );
}

export async function getProject(
  page: ChromeTab,
  projectId: string,
): Promise<DesignProject> {
  const reply = await postDesign(page, "GetProject", { projectId });

  return pickListedProject(reply);
}

export async function listDesignSystems(
  page: ChromeTab,
): Promise<DesignSystemChoice[]> {
  const projects = await listProjectsByKind(
    page,
    "design-systems",
    null,
    DESIGN_SYSTEM_LIMIT,
  );
  const settings = await postDesign(page, "GetOrgSettings", {});
  const defaultDesignSystemId = pickStringField(
    settings["defaultDesignSystemProjectUuid"],
  );
  const designSystems: DesignSystemChoice[] = [];

  for (const project of projects) {
    designSystems.push({
      id: project.id,
      name: project.name,
      isOrgDefault: project.id == defaultDesignSystemId,
    });
  }

  return designSystems;
}
