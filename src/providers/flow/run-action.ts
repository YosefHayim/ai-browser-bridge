// Runs a Flow studio operation on the open tab.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { FlowAction, FlowClipDownload } from "./action.ts";
import { flow } from "./flow.ts";

export async function runFlowAction(page: ChromeTab, action: FlowAction) {
  switch (action.name) {
    case "list-clips":
      return await flow.listClips(page);
    case "list-projects":
      return await flow.listProjects(page);
    case "generate": {
      const clip = await flow.generateClip(
        page,
        action.prompt,
        action.startImagePath,
      );
      const directory = action.directory;

      if (directory == null || directory.length == 0) {
        return clip;
      }

      const written = await flow.downloadClips(page, directory, clip.id);

      return { clip, written };
    }
    case "choose-model":
      return await flow.chooseModel(page, action.modelName);
    case "download":
      return await runFlowDownload(page, action);
    case "rename-clip":
      return await flow.renameClip(page, action.clipId, action.nextName);
    case "delete-clip":
      return await flow.deleteClip(page, action.clipId);
    case "extend":
      return await flow.extendClip(page, action.clipId, action.prompt);
    case "reuse":
      return await flow.reuseClip(page, action.clipId);
    case "rename-project":
      return await flow.renameProject(page, action.nextName);
    case "delete-project":
      return await flow.deleteProject(page);
    case "list-ingredients":
      return await flow.listIngredients(page);
    case "remove-ingredient":
      return await flow.removeIngredient(page, action.ingredientId);
    case "clear-ingredients":
      return await flow.clearIngredients(page);
  }
}

function runFlowDownload(
  page: ChromeTab,
  download: FlowClipDownload,
): Promise<string[]> {
  const clipId = download.clipId;
  const hasClipId = clipId != null;

  if (hasClipId) {
    return flow.downloadClips(page, download.directory, clipId);
  }

  return flow.downloadClips(page, download.directory);
}
