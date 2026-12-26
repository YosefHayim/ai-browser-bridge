// Checks that desk words become the ChatGPT action the background process will
// run.

import { describe, expect, test } from "vitest";
import { pickChatDeskAction } from "./chat-desk.ts";

const unknownDeskVerb =
  "Use delete-project, rename-conversation, archive-conversation, move-conversation, list-loose, search-history, list-tasks, create-task, download-files, download-conversation-files, wait-images, rewind, live-status, turn-on-connector, setup-connector, or clear-files.";

describe("pickChatDeskAction", () => {
  test("picks every desk verb", () => {
    expect(pickChatDeskAction(["delete-project", "Bridge"])).toEqual({
      name: "delete-project",
      projectName: "Bridge",
    });
    expect(
      pickChatDeskAction(["rename-conversation", "c-1", "Harbor"]),
    ).toEqual({
      name: "rename-conversation",
      conversationId: "c-1",
      nextTitle: "Harbor",
    });
    expect(pickChatDeskAction(["archive-conversation", "c-1"])).toEqual({
      name: "archive-conversation",
      conversationId: "c-1",
    });
    expect(pickChatDeskAction(["move-conversation", "c-1", "Bridge"])).toEqual({
      name: "move-conversation",
      conversationId: "c-1",
      projectName: "Bridge",
    });
    expect(pickChatDeskAction(["list-loose"])).toEqual({ name: "list-loose" });
    expect(pickChatDeskAction(["search-history", "harbor"])).toEqual({
      name: "search-history",
      query: "harbor",
    });
    expect(pickChatDeskAction(["list-tasks"])).toEqual({ name: "list-tasks" });
    expect(
      pickChatDeskAction(["create-task", "Digest", "9am", "Summarize"]),
    ).toEqual({
      name: "create-task",
      title: "Digest",
      when: "9am",
      prompt: "Summarize",
    });
    expect(pickChatDeskAction(["download-files", "/tmp/chat"])).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
    });
    expect(
      pickChatDeskAction(["download-files", "/tmp/chat", "file-1", "file-2"]),
    ).toEqual({
      name: "download-files",
      directory: "/tmp/chat",
      attachmentIds: ["file-1", "file-2"],
    });
    expect(
      pickChatDeskAction([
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
    expect(pickChatDeskAction(["wait-images", "3"])).toEqual({
      name: "wait-images",
      imageCount: 3,
    });
    expect(pickChatDeskAction(["rewind"])).toEqual({ name: "rewind" });
    expect(pickChatDeskAction(["rewind", "   "])).toEqual({ name: "rewind" });
    expect(pickChatDeskAction(["live-status"])).toEqual({
      name: "live-status",
    });
    expect(pickChatDeskAction(["turn-on-connector", "Drive"])).toEqual({
      name: "turn-on-connector",
      connectorName: "Drive",
    });
    expect(pickChatDeskAction(["setup-connector", "Bridge"])).toEqual({
      name: "setup-connector",
      connectorName: "Bridge",
    });
    expect(pickChatDeskAction(["clear-files"])).toEqual({
      name: "clear-files",
    });
  });

  test("keeps spaces in a name, title, project, query, prompt, and connector", () => {
    expect(
      pickChatDeskAction(["delete-project", "Bridge", "file", "desk"]),
    ).toEqual({
      name: "delete-project",
      projectName: "Bridge file desk",
    });
    expect(pickChatDeskAction(["delete-project", "  Bridge desk  "])).toEqual({
      name: "delete-project",
      projectName: "Bridge desk",
    });
    expect(
      pickChatDeskAction([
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
      pickChatDeskAction([
        "move-conversation",
        "c-1",
        "Bridge",
        "file",
        "desk",
      ]),
    ).toEqual({
      name: "move-conversation",
      conversationId: "c-1",
      projectName: "Bridge file desk",
    });
    expect(
      pickChatDeskAction(["search-history", "bridge", "file", "desk"]),
    ).toEqual({
      name: "search-history",
      query: "bridge file desk",
    });
    expect(
      pickChatDeskAction([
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
      pickChatDeskAction(["rewind", "Try", "the", "shorter", "prompt"]),
    ).toEqual({
      name: "rewind",
      replacement: "Try the shorter prompt",
    });
    expect(
      pickChatDeskAction(["turn-on-connector", "Google", "Drive"]),
    ).toEqual({
      name: "turn-on-connector",
      connectorName: "Google Drive",
    });
    expect(pickChatDeskAction(["download-files", "My", "folder"])).toEqual({
      name: "download-files",
      directory: "My",
      attachmentIds: ["folder"],
    });
  });

  test("rejects a missing or blank desk piece", () => {
    expect(() => pickChatDeskAction(["delete-project"])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickChatDeskAction(["delete-project", "   "])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickChatDeskAction(["delete-project", " ", " "])).toThrow(
      "Pass the project name.",
    );
    expect(() => pickChatDeskAction(["rename-conversation"])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() => pickChatDeskAction(["rename-conversation", "c-1"])).toThrow(
      "Pass the conversation id and the new title.",
    );
    expect(() =>
      pickChatDeskAction(["rename-conversation", "   ", "New title"]),
    ).toThrow("Pass the conversation id and the new title.");
    expect(() =>
      pickChatDeskAction(["rename-conversation", "c-1", "   "]),
    ).toThrow("Pass the conversation id and the new title.");
    expect(() => pickChatDeskAction(["archive-conversation"])).toThrow(
      "Pass the conversation id.",
    );
    expect(() => pickChatDeskAction(["archive-conversation", "   "])).toThrow(
      "Pass the conversation id.",
    );
    expect(() =>
      pickChatDeskAction(["archive-conversation", "c-1", "extra"]),
    ).toThrow("Pass the conversation id.");
    expect(() => pickChatDeskAction(["move-conversation"])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() => pickChatDeskAction(["move-conversation", "c-1"])).toThrow(
      "Pass the conversation id and the project name.",
    );
    expect(() =>
      pickChatDeskAction(["move-conversation", "   ", "Bridge"]),
    ).toThrow("Pass the conversation id and the project name.");
    expect(() =>
      pickChatDeskAction(["move-conversation", "c-1", "   "]),
    ).toThrow("Pass the conversation id and the project name.");
    expect(() => pickChatDeskAction(["list-loose", "extra"])).toThrow(
      "Loose history does not take more words.",
    );
    expect(() => pickChatDeskAction(["search-history"])).toThrow(
      "Pass the history query.",
    );
    expect(() => pickChatDeskAction(["search-history", "   "])).toThrow(
      "Pass the history query.",
    );
    expect(() => pickChatDeskAction(["list-tasks", "extra"])).toThrow(
      "Scheduled tasks list does not take more words.",
    );
    expect(() => pickChatDeskAction(["create-task"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() => pickChatDeskAction(["create-task", "Digest"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() => pickChatDeskAction(["create-task", "Digest", "9am"])).toThrow(
      "Pass the task title, the time, and the prompt.",
    );
    expect(() =>
      pickChatDeskAction(["create-task", "Digest", "9am", "   "]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() =>
      pickChatDeskAction(["create-task", "   ", "9am", "Summarize"]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() =>
      pickChatDeskAction(["create-task", "Digest", "   ", "Summarize"]),
    ).toThrow("Pass the task title, the time, and the prompt.");
    expect(() => pickChatDeskAction(["download-files"])).toThrow(
      "Pass the directory for the conversation files.",
    );
    expect(() => pickChatDeskAction(["download-files", "   "])).toThrow(
      "Pass the directory for the conversation files.",
    );
    expect(() =>
      pickChatDeskAction(["download-files", "/tmp/chat", "   "]),
    ).toThrow("Pass the directory for the conversation files.");
    expect(() =>
      pickChatDeskAction(["download-conversation-files", "   ", "/tmp/chat"]),
    ).toThrow("Pass the conversation id or title.");
    expect(() =>
      pickChatDeskAction(["download-conversation-files", "chat-1"]),
    ).toThrow("Pass the directory for the conversation files.");
    expect(() => pickChatDeskAction(["wait-images"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatDeskAction(["wait-images", "0"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatDeskAction(["wait-images", "-2"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatDeskAction(["wait-images", "1.5"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatDeskAction(["wait-images", "many"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatDeskAction(["wait-images", "2", "extra"])).toThrow(
      "Pass how many images to wait for.",
    );
    expect(() => pickChatDeskAction(["live-status", "extra"])).toThrow(
      "Live page status does not take more words.",
    );
    expect(() => pickChatDeskAction(["turn-on-connector"])).toThrow(
      "Pass the connector name.",
    );
    expect(() => pickChatDeskAction(["turn-on-connector", "   "])).toThrow(
      "Pass the connector name.",
    );
  });

  test("rejects an unknown desk verb", () => {
    expect(() => pickChatDeskAction([])).toThrow(unknownDeskVerb);
    expect(() => pickChatDeskAction(["drop"])).toThrow(unknownDeskVerb);
  });
});
