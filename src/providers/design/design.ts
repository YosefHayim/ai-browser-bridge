// Everything commands and actions can ask of Claude Design at claude.ai/design, from one signed-in tab.

import {
  getConversation,
  openConversation,
  renameConversation,
  startConversation,
} from "@/providers/design/conversations.ts";
import { createProject } from "@/providers/design/create-project.ts";
import {
  deleteFiles,
  downloadFiles,
  listFiles,
  putFiles,
} from "@/providers/design/files.ts";
import { sendMessage } from "@/providers/design/messages.ts";
import { chooseModel, getCatalog } from "@/providers/design/models.ts";
import { getStatus } from "@/providers/design/page.ts";
import {
  deleteProject,
  duplicateProject,
  listProjects,
  openProject,
  renameProject,
  setDesignSystems,
  starProject,
} from "@/providers/design/projects.ts";
import { DESIGN_HOME_URL } from "@/providers/design/service.ts";
import { shareProject } from "@/providers/design/sharing.ts";
import { downloadZip } from "@/providers/design/zip.ts";

export const design = {
  homeUrl: DESIGN_HOME_URL,
  getStatus,
  listProjects,
  getCatalog,
  chooseModel,
  openProject,
  createProject,
  sendMessage,
  startConversation,
  openConversation,
  setDesignSystems,
  getConversation,
  renameConversation,
  renameProject,
  duplicateProject,
  starProject,
  deleteProject,
  listFiles,
  putFiles,
  deleteFiles,
  downloadFiles,
  downloadZip,
  shareProject,
};
