import { describe, expect, test } from "vitest";
import { parseFlowAction } from "./parse-action.ts";

const unknownFlowVerb =
  "Use list-clips, list-projects, generate, choose-model, download, rename-clip, delete-clip, add-to-scene, reuse, rename-project, delete-project, list-ingredients, remove-ingredient, or clear-ingredients.";

describe("parseFlowAction", () => {
  test("picks each Flow studio operation", () => {
    expect(parseFlowAction(["list-clips"])).toEqual({ name: "list-clips" });
    expect(parseFlowAction(["list-projects"])).toEqual({
      name: "list-projects",
    });
    expect(
      parseFlowAction(["generate", "  red  ", " boat "], ["/tmp/start.png"]),
    ).toEqual({
      name: "generate",
      prompt: "red boat",
      startImagePath: "/tmp/start.png",
    });
    expect(
      parseFlowAction(
        ["generate", "red", "boat"],
        ["/tmp/start.png"],
        "/tmp/clips",
      ),
    ).toEqual({
      name: "generate",
      prompt: "red boat",
      startImagePath: "/tmp/start.png",
      directory: "/tmp/clips",
    });
    expect(parseFlowAction(["choose-model", "Veo", "3.1"])).toEqual({
      name: "choose-model",
      modelName: "Veo 3.1",
    });
    expect(parseFlowAction(["download", " /tmp/clips "])).toEqual({
      name: "download",
      directory: "/tmp/clips",
    });
    expect(parseFlowAction(["download", " /tmp/clips ", " clip-9 "])).toEqual({
      name: "download",
      directory: "/tmp/clips",
      clipId: "clip-9",
    });
    expect(
      parseFlowAction(["rename-clip", " clip-9 ", " River ", " cut "]),
    ).toEqual({
      name: "rename-clip",
      clipId: "clip-9",
      nextName: "River cut",
    });
    expect(parseFlowAction(["delete-clip", " clip-9 "])).toEqual({
      name: "delete-clip",
      clipId: "clip-9",
    });
    expect(parseFlowAction(["add-to-scene", " clip-9 "])).toEqual({
      name: "add-to-scene",
      clipId: "clip-9",
    });
    expect(parseFlowAction(["reuse", " clip-9 "])).toEqual({
      name: "reuse",
      clipId: "clip-9",
    });
    expect(parseFlowAction(["rename-project", " Harbor ", " cut "])).toEqual({
      name: "rename-project",
      nextName: "Harbor cut",
    });
    expect(parseFlowAction(["delete-project"])).toEqual({
      name: "delete-project",
    });
    expect(parseFlowAction(["list-ingredients"])).toEqual({
      name: "list-ingredients",
    });
    expect(parseFlowAction(["remove-ingredient", " ing-1 "])).toEqual({
      name: "remove-ingredient",
      ingredientId: "ing-1",
    });
    expect(parseFlowAction(["clear-ingredients"])).toEqual({
      name: "clear-ingredients",
    });
  });

  test("rejects a Flow studio operation that is missing its words", () => {
    expect(() => parseFlowAction(["list-clips", "more"])).toThrow(
      "Flow clip list does not take more words.",
    );
    expect(() => parseFlowAction(["list-projects", "more"])).toThrow(
      "Flow project list does not take more words.",
    );
    expect(() => parseFlowAction(["generate"])).toThrow("Pass the prompt.");
    expect(() =>
      parseFlowAction(["generate", " "], ["/tmp/start.png"]),
    ).toThrow("Pass the prompt.");
    expect(() =>
      parseFlowAction(["generate", "red", "", "boat"], ["/tmp/start.png"]),
    ).toThrow("Pass the prompt.");
    expect(() => parseFlowAction(["generate", "red boat"])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() => parseFlowAction(["generate", "red boat"], [])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() => parseFlowAction(["generate", "red boat"], [""])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() => parseFlowAction(["generate", "red boat"], ["   "])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() =>
      parseFlowAction(
        ["generate", "red boat"],
        ["/tmp/start.png", "/tmp/other.png"],
      ),
    ).toThrow("Flow generate takes one start image.");
    expect(() => parseFlowAction(["download"])).toThrow(
      "Pass the directory for the clips.",
    );
    expect(() => parseFlowAction(["download", " "])).toThrow(
      "Pass the directory for the clips.",
    );
    expect(() => parseFlowAction(["download", "/tmp/clips", "a", "b"])).toThrow(
      "Pass one clip id.",
    );
    expect(() => parseFlowAction(["download", "/tmp/clips", " "])).toThrow(
      "Pass one clip id.",
    );
    expect(() => parseFlowAction(["rename-clip"])).toThrow(
      "Pass the clip id and the new name.",
    );
    expect(() => parseFlowAction(["rename-clip", "clip-9"])).toThrow(
      "Pass the clip id and the new name.",
    );
    expect(() => parseFlowAction(["rename-clip", " ", "River cut"])).toThrow(
      "Pass the clip id and the new name.",
    );
    expect(() =>
      parseFlowAction(["rename-clip", "clip-9", "River", ""]),
    ).toThrow("Pass the clip id and the new name.");
    expect(() => parseFlowAction(["delete-clip"])).toThrow("Pass the clip id.");
    expect(() => parseFlowAction(["delete-clip", "clip-9", "other"])).toThrow(
      "Pass the clip id.",
    );
    expect(() => parseFlowAction(["delete-clip", " "])).toThrow(
      "Pass the clip id.",
    );
    expect(() => parseFlowAction(["add-to-scene"])).toThrow(
      "Pass the clip id.",
    );
    expect(() => parseFlowAction(["add-to-scene", "clip-9", "more"])).toThrow(
      "Pass the clip id.",
    );
    expect(() => parseFlowAction(["reuse"])).toThrow("Pass the clip id.");
    expect(() => parseFlowAction(["reuse", "clip-9", "other"])).toThrow(
      "Pass the clip id.",
    );
    expect(() => parseFlowAction(["rename-project"])).toThrow(
      "Pass the project name.",
    );
    expect(() => parseFlowAction(["rename-project", " "])).toThrow(
      "Pass the project name.",
    );
    expect(() => parseFlowAction(["rename-project", "Harbor", ""])).toThrow(
      "Pass the project name.",
    );
    expect(() => parseFlowAction(["delete-project", "more"])).toThrow(
      "Flow project delete does not take more words.",
    );
    expect(() => parseFlowAction(["list-ingredients", "more"])).toThrow(
      "Flow ingredient list does not take more words.",
    );
    expect(() => parseFlowAction(["remove-ingredient"])).toThrow(
      "Pass the ingredient id.",
    );
    expect(() =>
      parseFlowAction(["remove-ingredient", "ing-1", "other"]),
    ).toThrow("Pass the ingredient id.");
    expect(() => parseFlowAction(["remove-ingredient", " "])).toThrow(
      "Pass the ingredient id.",
    );
    expect(() => parseFlowAction(["clear-ingredients", "more"])).toThrow(
      "Flow ingredient clear does not take more words.",
    );
    expect(() => parseFlowAction([])).toThrow(unknownFlowVerb);
    expect(() => parseFlowAction(["drop"])).toThrow(unknownFlowVerb);
  });
});
