// Checks that typed words become the ChatGPT action the background process will
// run.

import { describe, expect, test } from "vitest";
import { pickChatAction } from "./chat-actions.ts";

const unknownActionVerb =
  "Use delete-project, rename-conversation, archive-conversation, move-conversation, list-loose, search-history, list-tasks, create-task, download-files, download-conversation-files, wait-images, rewind, live-status, turn-on-connector, setup-connector, or clear-files.";

describe("pickChatAction", () => {
  test("picks every action", () => {
    expect(pickChatAction(["delete-project", "Bridge"])).toEqual({
      name: "delete-project",
      projectName: "Bridge",
    });
    expect(pickChatAction(["rename-conversation", "c-1", "Harbor"])).toEqual({
      name: "rename-conversation",
      conversationId: "c-1",
      nextTitle: "Harbor",
    });
    expect(pickChatAction(["archive-conversation", "c-1"])).toEqual({
      name: "archive-conversation",
      conversationId: "c-1",
    });
    expect(pickChatAction(["move-conversation", "c-1", "Bridge"])).toEqual({
      name: "move-conversation",
      conversationId: "c-1",
      projectName: "Bridge",
    });
    expect(pickChatAction(["list-loose"])).toEqual({ name: "list-loose" });
    expect(pickChatAction(["search-history", "harbor"])).toEqual({
      name: "search-history",
      query: "harbor",
    });
    expect(pickChatAction(["list-tasks"])).toEqual({ name: "list-tasks" });
    expect(
      pickChatAction(["create-task", "Digest", "9am", "Summarize"]),
    ).toEqual({
      name: "create-task",
      title: "Digest",
      when: "9am",
      prompt: "Summarize",
    });
    expect(pickChatAction(["download-files", "/tmp/chat"])).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
    });
    expect(
      pickChatAction(["download-files", "/tmp/chat", "file-1", "file-2"]),
    ).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
      attachmentIds: ["file-1", "file-2"],
    });
    expect(
      pickChatAction([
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
    expect(pickChatAction(["wait-images", "3"])).toEqual({
      name: "wait-images",
      imageCount: 3,
    });
    expect(pickChatAction(["rewind"])).toEqual({ name: "rewind" });
    expect(pickChatAction(["rewind", "   "])).toEqual({ name: "rewind" });
    expect(pickChatAction(["live-status"])).toEqual({
      name: "live-status",
    });
    expect(pickChatAction(["turn-on-connector", "Drive"])).toEqual({
      name: "turn-on-connector",
      connectorName: "Drive",
    });
    expect(pickChatAction(["setup-connector", "Bridge"])).toEqual({
      name: "setup-connector",
      connectorName: "Bridge",
    });
    expect(pickChatAction(["clear-files"])).toEqual({
      name: "clear-files",
    });
  });

  test("keeps spaces in a name, title, project, query, prompt, and connector", () => {
    expect(
      pickChatAction(["delete-project", "Bridge", "file", "desk"]),
    ).toEqual({
      name: "delete-project",
      projectName: "Bridge file desk",
    });
    expect(pickChatAction(["delete-project", "  Bridge desk  "])).toEqual({
      name: "delete-project",
      projectName: "Bridge desk",
    });
    expect(
      pickChatAction([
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
      pickChatAction(["move-conversation", "c-1", "Bridge", "file", "desk"]),
    ).toEqual({
      name: "move-conversation",
      conversationId: "c-1",
      projectName: "Bridge file desk",
    });
    expect(
      pickChatAction(["search-history", "bridge", "file", "desk"]),
    ).toEqual({
      name: "search-history",
      query: "bridge file desk",
    });
    expect(
      pickChatAction([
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
      pickChatAction(["rewind", "Try", "the", "shorter", "prompt"]),
    ).toEqual({
      name: "rewind",
      replacement: "Try the shorter prompt",
    });
    expect(pickChatAction(["turn-on-connector", "Google", "Drive"])).toEqual({
      name: "turn-on-connector",
      connectorName: "Google Drive",
    });
    expect(pickChatAction(["download-files", "My", "folder"])).toEqual({
      name: "download-files",
      directory: "My",
      attachmentIds: ["folder"],
    });
  });

  test("rejects a missing or blank desk piece", () => {
    expect(() => pickChatAction(["delete-project"])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickChatAction(["delete-project", "   "])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickChatAction(["delete-project", " ", " "])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickChatAction(["rename-conversation"])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() => pickChatAction(["rename-conversation", "c-1"])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() =>
      pickChatAction(["rename-conversation", "   ", "New title"]),
    ).toThrow("Pass the conversation id and the new title.");
    expect(() => pickChatAction(["rename-conversation", "c-1", "   "])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() => pickChatAction(["archive-conversation"])).toThrow(
      "Pass the conversation id.",
    );
    expect(() => pickChatAction(["archive-conversation", "   "])).toThrow(
      "Pass the conversation id.",
    );
    expect(() =>
      pickChatAction(["archive-conversation", "c-1", "extra"]),
    ).toThrow("Pass the conversation id.");
    expect(() => pickChatAction(["move-conversation"])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() => pickChatAction(["move-conversation", "c-1"])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() =>
      pickChatAction(["move-conversation", "   ", "Bridge"]),
    ).toThrow("Pass the conversation id and the project name.");
    expect(() => pickChatAction(["move-conversation", "c-1", "   "])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() => pickChatAction(["list-loose", "extra"])).toThrow(
      "Loose history does not take more words.",
    );
    expect(() => pickChatAction(["search-history"])).toThrow(
      "Pass the history query.",
    );
    expect(() => pickChatAction(["search-history", "   "])).toThrow(
      "Pass the history query.",
    );
    expect(() => pickChatAction(["list-tasks", "extra"])).toThrow(
      "Scheduled tasks list does not take more words.",
    );
    expect(() => pickChatAction(["create-task"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() => pickChatAction(["create-task", "Digest"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() => pickChatAction(["create-task", "Digest", "9am"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() =>
      pickChatAction(["create-task", "Digest", "9am", "   "]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() =>
      pickChatAction(["create-task", "   ", "9am", "Summarize"]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() =>
      pickChatAction(["create-task", "Digest", "   ", "Summarize"]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() => pickChatAction(["download-files"])).toThrow(
      "Pass the directory for the conversation files.",
    );
    expect(() => pickChatAction(["download-files", "   "])).toThrow(
      "Pass the directory for the conversation files.",
    );
    expect(() =>
      pickChatAction(["download-files", "/tmp/chat", "   "]),
    ).toThrow("Pass the directory for the conversation files.");
    expect(() =>
      pickChatAction(["download-conversation-files", "   ", "/tmp/chat"]),
    ).toThrow("Pass the conversation id or title.");
    expect(() =>
      pickChatAction(["download-conversation-files", "chat-1"]),
    ).toThrow("Pass the directory for the conversation files.");
    expect(() => pickChatAction(["wait-images"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatAction(["wait-images", "0"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatAction(["wait-images", "-2"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatAction(["wait-images", "1.5"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatAction(["wait-images", "many"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatAction(["wait-images", "2", "extra"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatAction(["live-status", "extra"])).toThrow(
      "Live page status does not take more words.",
    );
    expect(() => pickChatAction(["turn-on-connector"])).toThrow(
      "Pass the connector name.",
    );
    expect(() => pickChatAction(["turn-on-connector", "   "])).toThrow(
      "Pass the connector name.",
    );
  });

  test("rejects an unknown desk verb", () => {
    expect(() => pickChatAction([])).toThrow(unknownActionVerb);
    expect(() => pickChatAction(["drop"])).toThrow(unknownActionVerb);
  });
});
