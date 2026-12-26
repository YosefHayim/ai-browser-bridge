// Checks that typed words become the ChatGPT action the background process will
// run.

import { describe, expect, test } from "vitest";
import { parseChatAction } from "./chat-actions.ts";

const unknownActionVerb =
  "Use delete-project, rename-conversation, archive-conversation, move-conversation, list-loose, search-history, list-tasks, create-task, download-files, download-conversation-files, wait-images, rewind, live-status, turn-on-connector, setup-connector, or clear-files.";

describe("parseChatAction", () => {
  test("picks every action", () => {
    expect(parseChatAction(["delete-project", "Bridge"])).toEqual({
      name: "delete-project",
      projectName: "Bridge",
    });
    expect(parseChatAction(["rename-conversation", "c-1", "Harbor"])).toEqual({
      name: "rename-conversation",
      conversationId: "c-1",
      nextTitle: "Harbor",
    });
    expect(parseChatAction(["archive-conversation", "c-1"])).toEqual({
      name: "archive-conversation",
      conversationId: "c-1",
    });
    expect(parseChatAction(["move-conversation", "c-1", "Bridge"])).toEqual({
      name: "move-conversation",
      conversationId: "c-1",
      projectName: "Bridge",
    });
    expect(parseChatAction(["list-loose"])).toEqual({ name: "list-loose" });
    expect(parseChatAction(["search-history", "harbor"])).toEqual({
      name: "search-history",
      query: "harbor",
    });
    expect(parseChatAction(["list-tasks"])).toEqual({ name: "list-tasks" });
    expect(
      parseChatAction(["create-task", "Digest", "9am", "Summarize"]),
    ).toEqual({
      name: "create-task",
      title: "Digest",
      when: "9am",
      prompt: "Summarize",
    });
    expect(parseChatAction(["download-files", "/tmp/chat"])).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
    });
    expect(
      parseChatAction(["download-files", "/tmp/chat", "file-1", "file-2"]),
    ).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
      attachmentIds: ["file-1", "file-2"],
    });
    expect(
      parseChatAction([
        "download-conversation-files",
        "Harbor ads",
        "/tmp/chat",
        "image-2",
      ]),
    ).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
      attachmentIds: ["image-2"],
      conversation: "Harbor ads",
    });
    expect(parseChatAction(["wait-images", "3"])).toEqual({
      name: "wait-images",
      imageCount: 3,
    });
    expect(parseChatAction(["rewind"])).toEqual({ name: "rewind" });
    expect(parseChatAction(["rewind", "   "])).toEqual({ name: "rewind" });
    expect(parseChatAction(["live-status"])).toEqual({
      name: "live-status",
    });
    expect(parseChatAction(["turn-on-connector", "Drive"])).toEqual({
      name: "turn-on-connector",
      connectorName: "Drive",
    });
    expect(parseChatAction(["setup-connector", "Bridge"])).toEqual({
      name: "setup-connector",
      connectorName: "Bridge",
    });
    expect(parseChatAction(["clear-files"])).toEqual({
      name: "clear-files",
    });
  });

  test("keeps spaces in a name, title, project, query, prompt, and connector", () => {
    expect(
      parseChatAction(["delete-project", "Bridge", "file", "desk"]),
    ).toEqual({
      name: "delete-project",
      projectName: "Bridge file desk",
    });
    expect(parseChatAction(["delete-project", "  Bridge desk  "])).toEqual({
      name: "delete-project",
      projectName: "Bridge desk",
    });
    expect(
      parseChatAction([
        "rename-conversation",
        "  c-1  ",
        "New",
        "desk",
        "title",
      ]),
    ).toEqual({
      name: "rename-conversation",
      conversationId: "c-1",
      nextTitle: "New desk title",
    });
    expect(
      parseChatAction(["move-conversation", "c-1", "Bridge", "file", "desk"]),
    ).toEqual({
      name: "move-conversation",
      conversationId: "c-1",
      projectName: "Bridge file desk",
    });
    expect(
      parseChatAction(["search-history", "bridge", "file", "desk"]),
    ).toEqual({
      name: "search-history",
      query: "bridge file desk",
    });
    expect(
      parseChatAction([
        "create-task",
        "Digest",
        "9am",
        "Summarize",
        "the",
        "inbox",
      ]),
    ).toEqual({
      name: "create-task",
      title: "Digest",
      when: "9am",
      prompt: "Summarize the inbox",
    });
    expect(
      parseChatAction(["rewind", "Try", "the", "shorter", "prompt"]),
    ).toEqual({
      name: "rewind",
      replacement: "Try the shorter prompt",
    });
    expect(parseChatAction(["turn-on-connector", "Google", "Drive"])).toEqual({
      name: "turn-on-connector",
      connectorName: "Google Drive",
    });
    expect(parseChatAction(["download-files", "My", "folder"])).toEqual({
      name: "download-files",
      directory: "My",
      attachmentIds: ["folder"],
    });
  });

  test("rejects a missing or blank word", () => {
    expect(() => parseChatAction(["delete-project"])).toThrow(
      "Pass the project name.",
    );
    expect(() => parseChatAction(["delete-project", "   "])).toThrow(
      "Pass the project name.",
    );
    expect(() => parseChatAction(["delete-project", " ", " "])).toThrow(
      "Pass the project name.",
    );
    expect(() => parseChatAction(["rename-conversation"])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() => parseChatAction(["rename-conversation", "c-1"])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() =>
      parseChatAction(["rename-conversation", "   ", "New title"]),
    ).toThrow("Pass the conversation id and the new title.");
    expect(() =>
      parseChatAction(["rename-conversation", "c-1", "   "]),
    ).toThrow("Pass the conversation id and the new title.");
    expect(() => parseChatAction(["archive-conversation"])).toThrow(
      "Pass the conversation id.",
    );
    expect(() => parseChatAction(["archive-conversation", "   "])).toThrow(
      "Pass the conversation id.",
    );
    expect(() =>
      parseChatAction(["archive-conversation", "c-1", "extra"]),
    ).toThrow("Pass the conversation id.");
    expect(() => parseChatAction(["move-conversation"])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() => parseChatAction(["move-conversation", "c-1"])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() =>
      parseChatAction(["move-conversation", "   ", "Bridge"]),
    ).toThrow("Pass the conversation id and the project name.");
    expect(() => parseChatAction(["move-conversation", "c-1", "   "])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() => parseChatAction(["list-loose", "extra"])).toThrow(
      "Loose history does not take more words.",
    );
    expect(() => parseChatAction(["search-history"])).toThrow(
      "Pass the history query.",
    );
    expect(() => parseChatAction(["search-history", "   "])).toThrow(
      "Pass the history query.",
    );
    expect(() => parseChatAction(["list-tasks", "extra"])).toThrow(
      "Scheduled tasks list does not take more words.",
    );
    expect(() => parseChatAction(["create-task"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() => parseChatAction(["create-task", "Digest"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() => parseChatAction(["create-task", "Digest", "9am"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() =>
      parseChatAction(["create-task", "Digest", "9am", "   "]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() =>
      parseChatAction(["create-task", "   ", "9am", "Summarize"]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() =>
      parseChatAction(["create-task", "Digest", "   ", "Summarize"]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() => parseChatAction(["download-files"])).toThrow(
      "Pass the directory for the conversation files.",
    );
    expect(() => parseChatAction(["download-files", "   "])).toThrow(
      "Pass the directory for the conversation files.",
    );
    expect(() =>
      parseChatAction(["download-files", "/tmp/chat", "   "]),
    ).toThrow("Pass the directory for the conversation files.");
    expect(() =>
      parseChatAction(["download-conversation-files", "   ", "/tmp/chat"]),
    ).toThrow("Pass the conversation id or title.");
    expect(() =>
      parseChatAction(["download-conversation-files", "chat-1"]),
    ).toThrow("Pass the directory for the conversation files.");
    expect(() => parseChatAction(["wait-images"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => parseChatAction(["wait-images", "0"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => parseChatAction(["wait-images", "-2"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => parseChatAction(["wait-images", "1.5"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => parseChatAction(["wait-images", "many"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => parseChatAction(["wait-images", "2", "extra"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => parseChatAction(["live-status", "extra"])).toThrow(
      "Live page status does not take more words.",
    );
    expect(() => parseChatAction(["turn-on-connector"])).toThrow(
      "Pass the connector name.",
    );
    expect(() => parseChatAction(["turn-on-connector", "   "])).toThrow(
      "Pass the connector name.",
    );
  });

  test("rejects an unknown action", () => {
    expect(() => parseChatAction([])).toThrow(unknownActionVerb);
    expect(() => parseChatAction(["drop"])).toThrow(unknownActionVerb);
  });
});
