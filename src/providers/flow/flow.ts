// Drives Google Flow, the video studio at labs.google.
// It reads the open project and clicks the same studio controls Flow shows.

import {
  addClipToScene,
  deleteClip,
  downloadClips,
  listClips,
  renameClip,
  reuseClip,
} from "./clips.ts";
import { generateClip } from "./generate-clip.ts";
import {
  clearIngredients,
  listIngredients,
  removeIngredient,
} from "./ingredients.ts";
import { FLOW_HOME_URL, pickFlowLabel, pickFlowName } from "./media-address.ts";
import { chooseModel } from "./models.ts";
import { deleteProject, listProjects, renameProject } from "./projects.ts";

const flowName = pickFlowName(FLOW_HOME_URL);
const flowLabel = pickFlowLabel(flowName);

export const flow = {
  homeUrl: FLOW_HOME_URL,
  id: flowName,
  label: flowLabel,
  listClips,
  listProjects,
  chooseModel,
  generateClip,
  downloadClips,
  renameClip,
  deleteClip,
  addClipToScene,
  reuseClip,
  renameProject,
  deleteProject,
  listIngredients,
  removeIngredient,
  clearIngredients,
};
