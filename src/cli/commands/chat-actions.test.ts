import { describe, expect, test } from "vitest";
import {
  pickConnectorWords,
  pickConversationActionWords,
  pickDownloadWords,
  pickLivePageWords,
  pickProjectDeleteWords,
  pickRewindWords,
  pickSetupConnectorWords,
  pickTasksWords,
} from "./chat-actions.ts";

describe("chat action command words", () => {
  test("maps project delete and conversation changes", () => {
    expect(pickProjectDeleteWords(["list"])).toBeUndefined();
    expect(pickProjectDeleteWords(["delete", "Bridge", "desk"])).toEqual([
      "delete-project",
      "Bridge",
      "desk",
    ]);
    expect(pickConversationActionWords(["Bridge notes"])).toBeUndefined();
    expect(
      pickConversationActionWords(["rename", "chat-1", "New", "title"]),
    ).toEqual(["rename-conversation", "chat-1", "New", "title"]);
    expect(pickConversationActionWords(["archive", "chat-1"])).toEqual([
      "archive-conversation",
      "chat-1",
    ]);
    expect(
      pickConversationActionWords(["move", "chat-1", "Bridge", "desk"]),
    ).toEqual(["move-conversation", "chat-1", "Bridge", "desk"]);
    expect(pickConversationActionWords(["loose"])).toEqual(["list-loose"]);
    expect(pickConversationActionWords(["history", "packing"])).toEqual([
      "search-history",
      "packing",
    ]);
  });

  test("maps tasks, files, rewind, the connector, and the live page", () => {
    expect(pickTasksWords([])).toEqual(["list-tasks"]);
    expect(pickTasksWords(["list"])).toEqual(["list-tasks"]);
    expect(
      pickTasksWords(["create", "Digest", "tomorrow", "Send", "it"]),
    ).toEqual(["create-task", "Digest", "tomorrow", "Send", "it"]);
    expect(() => pickTasksWords(["list", "extra"])).toThrow(
      "Scheduled tasks list does not take more words.",
    );
    expect(() => pickTasksWords(["drop"])).toThrow("Use list or create.");
    expect(pickDownloadWords(["/tmp/clips"])).toEqual([
      "download-files",
      "/tmp/clips",
    ]);
    expect(pickDownloadWords(["/tmp/clips", "image-1"], "chat-1")).toEqual([
      "download-conversation-files",
      "chat-1",
      "/tmp/clips",
      "image-1",
    ]);
    expect(() => pickDownloadWords(["wait", "2"], "chat-1")).toThrow(
      "--conversation works only with bridge download <folder>.",
    );
    expect(pickDownloadWords(["wait", "2"])).toEqual(["wait-images", "2"]);
    expect(pickDownloadWords(["clear"])).toEqual(["clear-files"]);
    expect(() => pickDownloadWords(["clear", "extra"])).toThrow(
      "Clearing composer files does not take more words.",
    );
    expect(pickRewindWords(["Say", "it", "again"])).toEqual([
      "rewind",
      "Say",
      "it",
      "again",
    ]);
    expect(pickConnectorWords(["Google", "Drive"])).toEqual([
      "turn-on-connector",
      "Google",
      "Drive",
    ]);
    expect(
      pickSetupConnectorWords(["Bridge", "desk", "https://example.com/mcp"]),
    ).toEqual({
      nameWords: ["Bridge", "desk"],
      connectorUrl: "https://example.com/mcp",
    });
    expect(() => pickSetupConnectorWords(["Bridge"])).toThrow(
      "Pass the connector name and address.",
    );
    expect(() => pickSetupConnectorWords(["Bridge", "not-a-url"])).toThrow(
      "Pass the connector address.",
    );
    expect(pickLivePageWords([])).toEqual(["live-status"]);
    expect(() => pickLivePageWords(["extra"])).toThrow(
      "Live page status does not take more words.",
    );
  });
});
