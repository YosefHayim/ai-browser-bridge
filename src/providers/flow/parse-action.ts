// Reads command words into a Flow studio operation, or says what is missing.

import type {
  FlowAction,
  FlowClipDelete,
  FlowClipDownload,
  FlowClipGenerate,
  FlowClipList,
  FlowClipRename,
  FlowClipReuse,
  FlowIngredientClear,
  FlowIngredientList,
  FlowIngredientRemove,
  FlowModelChoice,
  FlowProjectDelete,
  FlowProjectList,
  FlowProjectRename,
  FlowSceneClip,
} from "./action.ts";

export function pickFlowAction(
  positionals: readonly string[],
  filePaths?: readonly string[],
  directory?: string,
): FlowAction {
  const verb = positionals[0];

  switch (verb) {
    case "list-clips":
      return pickFlowClipList(positionals);
    case "list-projects":
      return pickFlowProjectList(positionals);
    case "generate":
      return pickFlowGenerate(positionals, filePaths, directory);
    case "choose-model":
      return pickFlowModelChoice(positionals);
    case "download":
      return pickFlowDownload(positionals);
    case "rename-clip":
      return pickFlowClipRename(positionals);
    case "delete-clip":
      return pickFlowClipDelete(positionals);
    case "add-to-scene":
      return pickFlowSceneClip(positionals);
    case "extend":
      throw new Error(
        "flow extend never made a clip longer: it only added the clip to a scene. Nothing was changed. Use bridge flow add-to-scene <clip>, or Extend in Flow itself.",
      );
    case "reuse":
      return pickFlowClipReuse(positionals);
    case "rename-project":
      return pickFlowProjectRename(positionals);
    case "delete-project":
      return pickFlowProjectDelete(positionals);
    case "list-ingredients":
      return pickFlowIngredientList(positionals);
    case "remove-ingredient":
      return pickFlowIngredientRemove(positionals);
    case "clear-ingredients":
      return pickFlowIngredientClear(positionals);
    default:
      throw new Error(
        "Use list-clips, list-projects, generate, choose-model, download, rename-clip, delete-clip, add-to-scene, reuse, rename-project, delete-project, list-ingredients, remove-ingredient, or clear-ingredients.",
      );
  }
}

// A blank word is rejected so a prompt or name cannot hide an empty piece.
function pickFlowPhrase(words: readonly string[]): string | null {
  const isPhraseMissing = words.length == 0;

  if (isPhraseMissing) {
    return null;
  }

  const phraseWords: string[] = [];

  for (const word of words) {
    const trimmedWord = word.trim();
    const isBlankWord = trimmedWord.length == 0;

    if (isBlankWord) {
      return null;
    }

    phraseWords.push(trimmedWord);
  }

  return phraseWords.join(" ");
}

function pickCommandWord(
  positionals: readonly string[],
  wordIndex: number,
): string | null {
  const word = positionals[wordIndex];

  if (word == null) {
    return null;
  }

  const trimmedWord = word.trim();
  const isBlankWord = trimmedWord.length == 0;

  if (isBlankWord) {
    return null;
  }

  return trimmedWord;
}

function pickSoleFlowWord(
  positionals: readonly string[],
  missingWordError: string,
): string {
  const hasOneWord = positionals.length == 2;

  if (hasOneWord == false) {
    throw new Error(missingWordError);
  }

  const word = pickCommandWord(positionals, 1);
  const isWordMissing = word == null;

  if (isWordMissing) {
    throw new Error(missingWordError);
  }

  return word;
}

function rejectExtraFlowWords(
  positionals: readonly string[],
  extraWordsError: string,
): void {
  const hasExtraWords = positionals.length > 1;

  if (hasExtraWords) {
    throw new Error(extraWordsError);
  }
}

function pickFlowClipList(positionals: readonly string[]): FlowClipList {
  rejectExtraFlowWords(positionals, "Flow clip list does not take more words.");

  return { name: "list-clips" };
}

function pickFlowProjectList(positionals: readonly string[]): FlowProjectList {
  rejectExtraFlowWords(
    positionals,
    "Flow project list does not take more words.",
  );

  return { name: "list-projects" };
}

function pickFlowGenerate(
  positionals: readonly string[],
  filePaths: readonly string[] | undefined,
  directory: string | undefined,
): FlowClipGenerate {
  const prompt = pickFlowPhrase(positionals.slice(1));
  const isPromptMissing = prompt == null;

  if (isPromptMissing) {
    throw new Error("Pass the prompt.");
  }

  const isFileListMissing = filePaths == null || filePaths.length == 0;

  if (isFileListMissing) {
    throw new Error("Pass the start image with --file.");
  }

  const startImagePath = filePaths[0];
  const isStartImageBlank =
    startImagePath == null || startImagePath.trim().length == 0;

  if (isStartImageBlank) {
    throw new Error("Pass the start image with --file.");
  }

  const hasExtraStartImages = filePaths.length > 1;

  if (hasExtraStartImages) {
    throw new Error("Flow generate takes one start image.");
  }

  const savedDirectory = directory?.trim() ?? "";

  if (savedDirectory.length == 0) {
    return { name: "generate", prompt, startImagePath };
  }

  return {
    name: "generate",
    prompt,
    startImagePath,
    directory: savedDirectory,
  };
}

function pickFlowModelChoice(positionals: readonly string[]): FlowModelChoice {
  const modelName = pickFlowPhrase(positionals.slice(1));

  if (modelName == null) {
    throw new Error("Pass the model name.");
  }

  return { name: "choose-model", modelName };
}

function pickFlowDownload(positionals: readonly string[]): FlowClipDownload {
  const directory = pickCommandWord(positionals, 1);
  const isDirectoryMissing = directory == null;

  if (isDirectoryMissing) {
    throw new Error("Pass the directory for the clips.");
  }

  const hasTooManyClipIds = positionals.length > 3;

  if (hasTooManyClipIds) {
    throw new Error("Pass one clip id.");
  }

  const hasClipId = positionals.length == 3;

  if (hasClipId == false) {
    return { name: "download", directory };
  }

  const clipId = pickCommandWord(positionals, 2);
  const isClipIdMissing = clipId == null;

  if (isClipIdMissing) {
    throw new Error("Pass one clip id.");
  }

  return { name: "download", directory, clipId };
}

function pickFlowClipRename(positionals: readonly string[]): FlowClipRename {
  const clipId = pickCommandWord(positionals, 1);
  const nextName = pickFlowPhrase(positionals.slice(2));
  const isRenameMissing = clipId == null || nextName == null;

  if (isRenameMissing) {
    throw new Error("Pass the clip id and the new name.");
  }

  return { name: "rename-clip", clipId, nextName };
}

function pickFlowClipDelete(positionals: readonly string[]): FlowClipDelete {
  const clipId = pickSoleFlowWord(positionals, "Pass the clip id.");

  return { name: "delete-clip", clipId };
}

function pickFlowSceneClip(positionals: readonly string[]): FlowSceneClip {
  const clipId = pickSoleFlowWord(positionals, "Pass the clip id.");

  return { name: "add-to-scene", clipId };
}

function pickFlowClipReuse(positionals: readonly string[]): FlowClipReuse {
  const clipId = pickSoleFlowWord(positionals, "Pass the clip id.");

  return { name: "reuse", clipId };
}

function pickFlowProjectRename(
  positionals: readonly string[],
): FlowProjectRename {
  const nextName = pickFlowPhrase(positionals.slice(1));
  const isNameMissing = nextName == null;

  if (isNameMissing) {
    throw new Error("Pass the project name.");
  }

  return { name: "rename-project", nextName };
}

function pickFlowProjectDelete(
  positionals: readonly string[],
): FlowProjectDelete {
  rejectExtraFlowWords(
    positionals,
    "Flow project delete does not take more words.",
  );

  return { name: "delete-project" };
}

function pickFlowIngredientList(
  positionals: readonly string[],
): FlowIngredientList {
  rejectExtraFlowWords(
    positionals,
    "Flow ingredient list does not take more words.",
  );

  return { name: "list-ingredients" };
}

function pickFlowIngredientRemove(
  positionals: readonly string[],
): FlowIngredientRemove {
  const ingredientId = pickSoleFlowWord(positionals, "Pass the ingredient id.");

  return { name: "remove-ingredient", ingredientId };
}

function pickFlowIngredientClear(
  positionals: readonly string[],
): FlowIngredientClear {
  rejectExtraFlowWords(
    positionals,
    "Flow ingredient clear does not take more words.",
  );

  return { name: "clear-ingredients" };
}
