// The Flow studio operations a command can ask for, one type each.

export interface FlowClipList {
  name: "list-clips";
}

export interface FlowProjectList {
  name: "list-projects";
}

export interface FlowClipGenerate {
  name: "generate";
  prompt: string;
  startImagePath: string;
  directory?: string;
}

export interface FlowModelChoice {
  name: "choose-model";
  modelName: string;
}

export interface FlowClipDownload {
  name: "download";
  directory: string;
  clipId?: string;
}

export interface FlowClipRename {
  name: "rename-clip";
  clipId: string;
  nextName: string;
}

export interface FlowClipDelete {
  name: "delete-clip";
  clipId: string;
}

export interface FlowClipExtend {
  name: "extend";
  clipId: string;
  prompt: string;
}

export interface FlowClipReuse {
  name: "reuse";
  clipId: string;
}

export interface FlowProjectRename {
  name: "rename-project";
  nextName: string;
}

export interface FlowProjectDelete {
  name: "delete-project";
}

export interface FlowIngredientList {
  name: "list-ingredients";
}

export interface FlowIngredientRemove {
  name: "remove-ingredient";
  ingredientId: string;
}

export interface FlowIngredientClear {
  name: "clear-ingredients";
}

export type FlowAction =
  | FlowClipList
  | FlowProjectList
  | FlowClipGenerate
  | FlowModelChoice
  | FlowClipDownload
  | FlowClipRename
  | FlowClipDelete
  | FlowClipExtend
  | FlowClipReuse
  | FlowProjectRename
  | FlowProjectDelete
  | FlowIngredientList
  | FlowIngredientRemove
  | FlowIngredientClear;
