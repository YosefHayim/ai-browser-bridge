import { describe, expect, test } from "vitest";
import {
  createConnectorWords,
  createRewindWords,
  parseConversationActionWords,
  parseDownloadWords,
  parseLivePageWords,
  parseProjectDeleteWords,
  parseSetupConnectorWords,
  parseTasksWords,
} from "./chat-actions.ts";

describe("chat action command words", () => {
  test("maps project delete and conversation changes", () => {
    expect(parseProjectDeleteWords(["list"])).toBeUndefined();
    expect(parseProjectDeleteWords(["delete", "Bridge", "desk"])).toEqual([
      "delete-project",
      "Bridge",
      "desk",
    ]);
    expect(parseConversationActionWords(["Bridge notes"])).toBeUndefined();
    expect(
      parseConversationActionWords(["rename", "chat-1", "New", "title"]),
    ).toEqual(["rename-conversation", "chat-1", "New", "title"]);
    expect(parseConversationActionWords(["archive", "chat-1"])).toEqual([
      "archive-conversation",
      "chat-1",
    ]);
    expect(
      parseConversationActionWords(["move", "chat-1", "Bridge", "desk"]),
    ).toEqual(["move-conversation", "chat-1", "Bridge", "desk"]);
    expect(parseConversationActionWords(["loose"])).toEqual(["list-loose"]);
    expect(parseConversationActionWords(["history", "packing"])).toEqual([
      "search-history",
      "packing",
    ]);
  });

  test("maps tasks, files, rewind, the connector, and the live page", () => {
    expect(parseTasksWords([])).toEqual(["list-tasks"]);
    expect(parseTasksWords(["list"])).toEqual(["list-tasks"]);
    expect(
      parseTasksWords(["create", "Digest", "tomorrow", "Send", "it"]),
    ).toEqual(["create-task", "Digest", "tomorrow", "Send", "it"]);
    expect(() => parseTasksWords(["list", "extra"])).toThrow(
      "Scheduled tasks list does not take more words.",
    );
    expect(() => parseTasksWords(["drop"])).toThrow("Use list or create.");
    expect(parseDownloadWords(["/tmp/clips"])).toEqual([
      "download-files",
      "/tmp/clips",
    ]);
    expect(parseDownloadWords(["/tmp/clips", "image-1"], "chat-1")).toEqual([
      "download-conversation-files",
      "chat-1",
      "/tmp/clips",
      "image-1",
    ]);
    expect(() => parseDownloadWords(["wait", "2"], "chat-1")).toThrow(
      "--conversation works only with bridge download <folder>.",
    );
    expect(parseDownloadWords(["wait", "2"])).toEqual(["wait-images", "2"]);
    expect(parseDownloadWords(["clear"])).toEqual(["clear-files"]);
    expect(() => parseDownloadWords(["clear", "extra"])).toThrow(
      "Clearing composer files does not take more words.",
    );
    expect(createRewindWords(["Say", "it", "again"])).toEqual([
      "rewind",
      "Say",
      "it",
      "again",
    ]);
    expect(createConnectorWords(["Google", "Drive"])).toEqual([
      "turn-on-connector",
      "Google",
      "Drive",
    ]);
    expect(
      parseSetupConnectorWords(["Bridge", "desk", "https://example.com/mcp"]),
    ).toEqual({
      nameWords: ["Bridge", "desk"],
      connectorUrl: "https://example.com/mcp",
    });
    expect(() => parseSetupConnectorWords(["Bridge"])).toThrow(
      "Pass the connector name and address.",
    );
    expect(() => parseSetupConnectorWords(["Bridge", "not-a-url"])).toThrow(
      "Pass the connector address.",
    );
    expect(parseLivePageWords([])).toEqual(["live-status"]);
    expect(() => parseLivePageWords(["extra"])).toThrow(
      "Live page status does not take more words.",
    );
  });
});
