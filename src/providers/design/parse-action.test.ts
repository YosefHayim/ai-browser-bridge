// Checks that design command words become one operation and that bad words are refused.

import { describe, expect, test } from "vitest";
import {
  type DesignActionExtras,
  pickDesignAction,
} from "@/providers/design/parse-action.ts";

const unknownDesignVerbSentence =
  "Use status, list-projects, catalog, choose-model, open, create, send, conversation, new-conversation, open-conversation, rename-conversation, rename-project, duplicate, star, unstar, design-systems, delete-project, list-files, put-files, delete-files, download-files, download-zip, or share.";

describe("pickDesignAction", function describePickDesignAction() {
  test("picks every design verb", function picksEveryDesignVerb() {
    expect(pickDesignAction(["  status  "])).toEqual({ verb: "status" });
    expect(pickDesignAction(["list-projects"])).toEqual({
      verb: "list-projects",
    });
    expect(
      pickDesignAction(["list-projects", "  mobile  ", "  app  "]),
    ).toEqual({
      verb: "list-projects",
      query: "mobile app",
    });
    expect(pickDesignAction(["catalog"])).toEqual({ verb: "catalog" });
    expect(pickDesignAction(["choose-model", "Opus"])).toEqual({
      verb: "choose-model",
      modelName: "Opus",
    });
    expect(pickDesignAction(["open", "  p1  "])).toEqual({
      verb: "open",
      projectId: "p1",
    });
    expect(pickDesignAction(["create", "Deck"])).toEqual({
      verb: "create",
      projectName: "Deck",
    });
    expect(pickDesignAction(["send", "p1", "Hello"])).toEqual({
      verb: "send",
      projectId: "p1",
      message: "Hello",
    });
    expect(pickDesignAction(["conversation", "p1"])).toEqual({
      verb: "conversation",
      projectId: "p1",
    });
    expect(pickDesignAction(["conversation", "p1", "c1"])).toEqual({
      verb: "conversation",
      projectId: "p1",
      conversationId: "c1",
    });
    expect(
      pickDesignAction(["rename-conversation", "p1", "c1", "Quarterly"]),
    ).toEqual({
      verb: "rename-conversation",
      projectId: "p1",
      conversationId: "c1",
      nextTitle: "Quarterly",
    });
    expect(pickDesignAction(["rename-project", "p1", "Deck"])).toEqual({
      verb: "rename-project",
      projectId: "p1",
      nextName: "Deck",
    });
    expect(pickDesignAction(["duplicate", "p1"])).toEqual({
      verb: "duplicate",
      projectId: "p1",
    });
    expect(pickDesignAction(["star", "p1"])).toEqual({
      verb: "star",
      projectId: "p1",
    });
    expect(pickDesignAction(["unstar", "p1"])).toEqual({
      verb: "unstar",
      projectId: "p1",
    });
    expect(pickDesignAction(["new-conversation", "p1"])).toEqual({
      verb: "new-conversation",
      projectId: "p1",
    });
    expect(pickDesignAction(["open-conversation", "p1", "c1"])).toEqual({
      verb: "open-conversation",
      projectId: "p1",
      conversationId: "c1",
    });
    expect(pickDesignAction(["design-systems", "p1"])).toEqual({
      verb: "design-systems",
      projectId: "p1",
      designSystemIds: [],
    });
    expect(pickDesignAction(["design-systems", "p1", "ds1", "ds2"])).toEqual({
      verb: "design-systems",
      projectId: "p1",
      designSystemIds: ["ds1", "ds2"],
    });
    expect(pickDesignAction(["delete-project", "p1"])).toEqual({
      verb: "delete-project",
      projectId: "p1",
    });
    expect(pickDesignAction(["list-files", "p1"])).toEqual({
      verb: "list-files",
      projectId: "p1",
    });
    expect(
      pickDesignAction(["delete-files", "p1", "src/a.txt", "src/b.txt"]),
    ).toEqual({
      verb: "delete-files",
      projectId: "p1",
      filePaths: ["src/a.txt", "src/b.txt"],
    });
    expect(pickDesignAction(["download-files", "p1", "out"])).toEqual({
      verb: "download-files",
      projectId: "p1",
      directory: "out",
    });
    expect(
      pickDesignAction(["download-files", "p1", "out", "  a.txt  ", "b.txt"]),
    ).toEqual({
      verb: "download-files",
      projectId: "p1",
      directory: "out",
      filePaths: ["a.txt", "b.txt"],
    });
    expect(pickDesignAction(["download-zip", "p1", "out"])).toEqual({
      verb: "download-zip",
      projectId: "p1",
      directory: "out",
    });
    expect(pickDesignAction(["share", " p1 ", " private ", " edit "])).toEqual({
      verb: "share",
      projectId: "p1",
      access: "private",
      permission: "edit",
    });
    expect(pickDesignAction(["share", "p1", "public", "owner"])).toEqual({
      verb: "share",
      projectId: "p1",
      access: "public",
      permission: "owner",
    });
  });

  test("joins a spaced name and keeps extras", function joinsSpacedNameAndExtras() {
    expect(pickDesignAction(["create", "  Bridge  ", "  deck  "])).toEqual({
      verb: "create",
      projectName: "Bridge deck",
    });
    expect(
      pickDesignAction(["create", "Bridge deck"], { prompt: "Make a poster" }),
    ).toEqual({
      verb: "create",
      projectName: "Bridge deck",
      prompt: "Make a poster",
    });
    expect(pickDesignAction(["create", "Bridge deck"], { prompt: "" })).toEqual(
      {
        verb: "create",
        projectName: "Bridge deck",
      },
    );
    expect(
      pickDesignAction(["choose-model", "Opus", "4.5"], { effort: "high" }),
    ).toEqual({
      verb: "choose-model",
      modelName: "Opus 4.5",
      effort: "high",
    });
    expect(pickDesignAction(["choose-model", "Opus", "high"])).toEqual({
      verb: "choose-model",
      modelName: "Opus high",
    });
    expect(pickDesignAction(["choose-model", "Opus"], { effort: "" })).toEqual({
      verb: "choose-model",
      modelName: "Opus",
    });
    expect(pickDesignAction(["send", "p1", "Ship", "the", "poster"])).toEqual({
      verb: "send",
      projectId: "p1",
      message: "Ship the poster",
    });
    expect(
      pickDesignAction(["create", "Deck"], {
        prompt: "Make a poster",
        template: "Slides",
        filePaths: ["notes.txt"],
        waitMilliseconds: 0,
      }),
    ).toEqual({
      verb: "create",
      projectName: "Deck",
      prompt: "Make a poster",
      template: "Slides",
      filePaths: ["notes.txt"],
      waitMilliseconds: 0,
    });
    expect(
      pickDesignAction(["send", "p1", "Hello"], {
        conversationId: "c1",
        filePaths: ["notes.txt"],
      }),
    ).toEqual({
      verb: "send",
      projectId: "p1",
      message: "Hello",
      conversationId: "c1",
      filePaths: ["notes.txt"],
    });
    expect(
      pickDesignAction([
        "rename-conversation",
        "p1",
        "c1",
        "Quarterly",
        "review",
      ]),
    ).toEqual({
      verb: "rename-conversation",
      projectId: "p1",
      conversationId: "c1",
      nextTitle: "Quarterly review",
    });
    expect(
      pickDesignAction(["rename-project", "p1", "Bridge", "deck"]),
    ).toEqual({
      verb: "rename-project",
      projectId: "p1",
      nextName: "Bridge deck",
    });
    expect(
      pickDesignAction(["put-files", "p1"], {
        filePaths: ["notes/a.txt", "notes/b.txt"],
      }),
    ).toEqual({
      verb: "put-files",
      projectId: "p1",
      filePaths: ["notes/a.txt", "notes/b.txt"],
    });
  });

  test("refuses a design verb that is missing its words", function refusesMissingDesignWords() {
    expectDesignRefusal(
      ["status", "now"],
      "Design status does not take more words.",
    );
    expectDesignRefusal(
      ["catalog", "all"],
      "Design catalog does not take more words.",
    );
    expectDesignRefusal(["choose-model"], "Pass the model name.");
    expectDesignRefusal(["choose-model", "Opus", " "], "Pass the model name.");
    expectDesignRefusal(["open"], "Pass the project id.");
    expectDesignRefusal(["open", " "], "Pass the project id.");
    expectDesignRefusal(["open", "p1", "p2"], "Pass the project id.");
    expectDesignRefusal(["create"], "Pass the project name.");
    expectDesignRefusal(["create", "Bridge", " "], "Pass the project name.");
    expectDesignRefusal(["send", "p1"], "Pass the project id and the message.");
    expectDesignRefusal(
      ["send", " ", "Hello"],
      "Pass the project id and the message.",
    );
    expectDesignRefusal(["conversation"], "Pass the project id.");
    expectDesignRefusal(
      ["conversation", "p1", "c1", "c2"],
      "Pass one conversation id.",
    );
    expectDesignRefusal(
      ["conversation", "p1", " "],
      "Pass one conversation id.",
    );
    expectDesignRefusal(
      ["rename-conversation", "p1", "c1"],
      "Pass the project id, the conversation id, and the new title.",
    );
    expectDesignRefusal(
      ["rename-project", "p1"],
      "Pass the project id and the new name.",
    );
    expectDesignRefusal(["duplicate", "p1", "p2"], "Pass the project id.");
    expectDesignRefusal(["star"], "Pass the project id.");
    expectDesignRefusal(["unstar", "p1", "p2"], "Pass the project id.");
    expectDesignRefusal(["new-conversation"], "Pass the project id.");
    expectDesignRefusal(
      ["open-conversation", "p1"],
      "Pass the project id and the conversation id.",
    );
    expectDesignRefusal(["design-systems"], "Pass the project id.");
    expectDesignRefusal(["create", "Deck"], "A template needs a prompt.", {
      template: "Slides",
    });
    expectDesignRefusal(["create", "Deck"], "A file needs a prompt.", {
      filePaths: ["notes.txt"],
    });
    expectDesignRefusal(["delete-project", " "], "Pass the project id.");
    expectDesignRefusal(["list-files", "p1", "extra"], "Pass the project id.");
    expectDesignRefusal(["put-files"], "Pass the project id.");
    expectDesignRefusal(["put-files", "p1"], "Pass the files with --file.");
    expectDesignRefusal(["put-files", "p1"], "Pass the files with --file.", {
      filePaths: [],
    });
    expectDesignRefusal(
      ["delete-files", "p1"],
      "Pass the project id and the file paths.",
    );
    expectDesignRefusal(
      ["download-files", "p1"],
      "Pass the project id and the directory.",
    );
    expectDesignRefusal(
      ["download-zip", "p1", "out", "extra"],
      "Pass the project id and the directory.",
    );
    expectDesignRefusal(
      ["share", "p1", "private"],
      "Pass the project id, the access, and the permission.",
    );
    expectDesignRefusal(["drop"], unknownDesignVerbSentence);
    expectDesignRefusal([], unknownDesignVerbSentence);
    expectDesignRefusal(
      ["list-projects", "mobile", " "],
      unknownDesignVerbSentence,
    );
  });
});

function expectDesignRefusal(
  positionals: readonly string[],
  sentence: string,
  extras?: DesignActionExtras,
): void {
  function pickRefusedAction(): void {
    pickDesignAction(positionals, extras);
  }

  expect(pickRefusedAction).toThrow(sentence);
}
