import { describe, expect, test } from "vitest";
import { pickFlowAction } from "./flow-action.ts";

const unknownFlowVerb =
  "Use list-clips, list-projects, generate, choose-model, download, rename-clip, delete-clip, extend, reuse, rename-project, delete-project, list-ingredients, remove-ingredient, or clear-ingredients.";

describe("pickFlowAction", () => {
  test("picks each Flow studio operation", () => {
    expect(pickFlowAction(["list-clips"])).toEqual({ name: "list-clips" });
    expect(pickFlowAction(["list-projects"])).toEqual({
      name: "list-projects",
    });
    expect(
      pickFlowAction(["generate", "  red  ", " boat "], ["/tmp/start.png"]),
    ).toEqual({
      name: "generate",
      prompt: "red boat",
      startImagePath: "/tmp/start.png",
    });
    expect(
      pickFlowAction(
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
    expect(pickFlowAction(["choose-model", "Veo", "3.1"])).toEqual({
      name: "choose-model",
      modelName: "Veo 3.1",
    });
    expect(pickFlowAction(["download", " /tmp/clips "])).toEqual({
      name: "download",
      directory: "/tmp/clips",
    });
    expect(pickFlowAction(["download", " /tmp/clips ", " clip-9 "])).toEqual({
      name: "download",
      directory: "/tmp/clips",
      clipId: "clip-9",
    });
    expect(
      pickFlowAction(["rename-clip", " clip-9 ", " River ", " cut "]),
    ).toEqual({
      name: "rename-clip",
      clipId: "clip-9",
      nextName: "River cut",
    });
    expect(pickFlowAction(["delete-clip", " clip-9 "])).toEqual({
      name: "delete-clip",
      clipId: "clip-9",
    });
    expect(pickFlowAction(["extend", " clip-9 ", " keep ", " going "])).toEqual(
      {
        name: "extend",
        clipId: "clip-9",
        prompt: "keep going",
      },
    );
    expect(pickFlowAction(["reuse", " clip-9 "])).toEqual({
      name: "reuse",
      clipId: "clip-9",
    });
    expect(pickFlowAction(["rename-project", " Harbor ", " cut "])).toEqual({
      name: "rename-project",
      nextName: "Harbor cut",
    });
    expect(pickFlowAction(["delete-project"])).toEqual({
      name: "delete-project",
    });
    expect(pickFlowAction(["list-ingredients"])).toEqual({
      name: "list-ingredients",
    });
    expect(pickFlowAction(["remove-ingredient", " ing-1 "])).toEqual({
      name: "remove-ingredient",
      ingredientId: "ing-1",
    });
    expect(pickFlowAction(["clear-ingredients"])).toEqual({
      name: "clear-ingredients",
    });
  });

  test("rejects a Flow studio operation that is missing its words", () => {
    expect(() => pickFlowAction(["list-clips", "more"])).toThrow(
      "Flow clip list does not take more words.",
    );
    expect(() => pickFlowAction(["list-projects", "more"])).toThrow(
      "Flow project list does not take more words.",
    );
    expect(() => pickFlowAction(["generate"])).toThrow("Pass the prompt.");
    expect(() => pickFlowAction(["generate", " "], ["/tmp/start.png"])).toThrow(
      "Pass the prompt.",
    );
    expect(() =>
      pickFlowAction(["generate", "red", "", "boat"], ["/tmp/start.png"]),
    ).toThrow("Pass the prompt.");
    expect(() => pickFlowAction(["generate", "red boat"])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() => pickFlowAction(["generate", "red boat"], [])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() => pickFlowAction(["generate", "red boat"], [""])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() => pickFlowAction(["generate", "red boat"], ["   "])).toThrow(
      "Pass the start image with --file.",
    );
    expect(() =>
      pickFlowAction(
        ["generate", "red boat"],
        ["/tmp/start.png", "/tmp/other.png"],
      ),
    ).toThrow("Flow generate takes one start image.");
    expect(() => pickFlowAction(["download"])).toThrow(
      "Pass the directory for the clips.",
    );
    expect(() => pickFlowAction(["download", " "])).toThrow(
      "Pass the directory for the clips.",
    );
    expect(() => pickFlowAction(["download", "/tmp/clips", "a", "b"])).toThrow(
      "Pass one clip id.",
    );
    expect(() => pickFlowAction(["download", "/tmp/clips", " "])).toThrow(
      "Pass one clip id.",
    );
    expect(() => pickFlowAction(["rename-clip"])).toThrow(
      "Pass the clip id and the new name.",
    );
    expect(() => pickFlowAction(["rename-clip", "clip-9"])).toThrow(
      "Pass the clip id and the new name.",
    );
    expect(() => pickFlowAction(["rename-clip", " ", "River cut"])).toThrow(
      "Pass the clip id and the new name.",
    );
    expect(() =>
      pickFlowAction(["rename-clip", "clip-9", "River", ""]),
    ).toThrow("Pass the clip id and the new name.");
    expect(() => pickFlowAction(["delete-clip"])).toThrow(
      /^Pass the clip id\.$/,
    );
    expect(() => pickFlowAction(["delete-clip", "clip-9", "other"])).toThrow(
      /^Pass the clip id\.$/,
    );
    expect(() => pickFlowAction(["delete-clip", " "])).toThrow(
      /^Pass the clip id\.$/,
    );
    expect(() => pickFlowAction(["extend"])).toThrow(
      "Pass the clip id and the prompt.",
    );
    expect(() => pickFlowAction(["extend", "clip-9"])).toThrow(
      "Pass the clip id and the prompt.",
    );
    expect(() => pickFlowAction(["extend", " ", "keep going"])).toThrow(
      "Pass the clip id and the prompt.",
    );
    expect(() => pickFlowAction(["extend", "clip-9", "keep", ""])).toThrow(
      "Pass the clip id and the prompt.",
    );
    expect(() => pickFlowAction(["reuse"])).toThrow(/^Pass the clip id\.$/);
    expect(() => pickFlowAction(["reuse", "clip-9", "other"])).toThrow(
      /^Pass the clip id\.$/,
    );
    expect(() => pickFlowAction(["rename-project"])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickFlowAction(["rename-project", " "])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickFlowAction(["rename-project", "Harbor", ""])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickFlowAction(["delete-project", "more"])).toThrow(
      "Flow project delete does not take more words.",
    );
    expect(() => pickFlowAction(["list-ingredients", "more"])).toThrow(
      "Flow ingredient list does not take more words.",
    );
    expect(() => pickFlowAction(["remove-ingredient"])).toThrow(
      "Pass the ingredient id.",
    );
    expect(() =>
      pickFlowAction(["remove-ingredient", "ing-1", "other"]),
    ).toThrow("Pass the ingredient id.");
    expect(() => pickFlowAction(["remove-ingredient", " "])).toThrow(
      "Pass the ingredient id.",
    );
    expect(() => pickFlowAction(["clear-ingredients", "more"])).toThrow(
      "Flow ingredient clear does not take more words.",
    );
    expect(() => pickFlowAction([])).toThrow(unknownFlowVerb);
    expect(() => pickFlowAction(["drop"])).toThrow(unknownFlowVerb);
  });
});
