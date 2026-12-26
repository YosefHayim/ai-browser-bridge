// Checks reading, renaming, starting and opening conversations.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  CHAT_COMPOSER,
  createDeckDocument,
  createDesignScript,
  createScriptedDesignTab,
  encodeProjectDocument,
  getCallField,
  PROJECT_URL,
  STOP_CONTROL,
} from "@/providers/design/fake-design-tab.ts";

describe("conversations while a turn is running", function describeRunningTurn() {
  test("starts no new chat", async function startsNoNewChat() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER, STOP_CONTROL],
    });

    await expect(
      design.startConversation(createScriptedDesignTab(script), "p1"),
    ).rejects.toThrow("running a turn");
    expect(script.clickedLabels).toEqual([]);
  });

  test("opens no other chat", async function opensNoOtherChat() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [STOP_CONTROL],
    });

    await expect(
      design.openConversation(createScriptedDesignTab(script), "p1", "c2"),
    ).rejects.toThrow("running a turn");
    expect(script.serviceCalls).toEqual([]);
  });

  test("renames no chat", async function renamesNoChat() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [STOP_CONTROL],
    });

    await expect(
      design.renameConversation(
        createScriptedDesignTab(script),
        "p1",
        "c1",
        "Renamed",
      ),
    ).rejects.toThrow("running a turn");
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("getConversation", function describeGetConversation() {
  test("reads the active conversation", async function readsActiveConversation() {
    const script = createDesignScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(createDeckDocument()),
          version: "v3",
        },
      },
    });
    const read = await design.getConversation(
      createScriptedDesignTab(script),
      "p1",
    );

    expect(read.projectId).toBe("p1");
    expect(read.conversations).toHaveLength(1);
    expect(read.conversation).toMatchObject({
      id: "c1",
      title: "Deck chat",
      messageCount: 2,
      marks: { active: true, open: true, lastOpened: null },
    });
    expect(read.messages).toEqual([
      {
        id: "m1",
        role: "user",
        kind: null,
        messageCopy: "Hello",
        sentAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "m2",
        role: "assistant",
        kind: "text",
        messageCopy: "Done",
        sentAt: null,
      },
    ]);
  });

  test("throws when the project has no conversation", async function throwsWhenConversationMissing() {
    const script = createDesignScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument({ chats: {}, closedChats: [] }),
          version: "v1",
        },
      },
    });

    await expect(
      design.getConversation(createScriptedDesignTab(script), "p1"),
    ).rejects.toThrow("no such conversation");
  });
});

describe("renameConversation", function describeRenameConversation() {
  test("renames an open conversation", async function renamesOpenConversation() {
    const script = createDesignScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(createDeckDocument()),
          version: "v3",
        },
        UpdateProjectData: {},
      },
    });

    await design.renameConversation(
      createScriptedDesignTab(script),
      "p1",
      "c1",
      "Renamed",
    );

    const encoded = getCallField(script, "UpdateProjectData", "data");
    const decoded: unknown = JSON.parse(
      Buffer.from(String(encoded), "base64").toString("utf8"),
    );

    expect(getCallField(script, "UpdateProjectData", "expectedVersion")).toBe(
      "v3",
    );
    expect(decoded).toMatchObject({
      customFlag: true,
      chats: {
        c1: { title: "Renamed", titleIsGenerated: false },
      },
    });
  });

  test("throws when the conversation is missing", async function throwsWhenConversationMissing() {
    const script = createDesignScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(createDeckDocument()),
          version: "v3",
        },
      },
    });

    await expect(
      design.renameConversation(
        createScriptedDesignTab(script),
        "p1",
        "missing",
        "Renamed",
      ),
    ).rejects.toThrow("no conversation missing");
  });
});

describe("startConversation", function describeStartConversation() {
  test("reads the conversation the page saves", async function readsSavedConversation() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER],
      nextReplies: {
        GetProjectData: [
          {
            data: encodeProjectDocument(createDeckDocument()),
            version: "v1",
          },
          {
            data: encodeProjectDocument({
              chats: {
                c1: { id: "c1", title: "Deck chat", messages: [] },
                c2: { id: "c2", title: "New", messages: [] },
              },
              closedChats: [],
              viewState: { activeChatId: "c2" },
            }),
            version: "v2",
          },
        ],
      },
    });
    const conversationId = await design.startConversation(
      createScriptedDesignTab(script),
      "p1",
    );

    expect(conversationId).toBe("c2");
    expect(script.clickedLabels).toEqual(["New chat"]);
  });

  test("throws when New chat is missing", async function throwsWhenNewChatMissing() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER],
      clickTextOk: false,
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(createDeckDocument()),
          version: "v1",
        },
      },
    });

    await expect(
      design.startConversation(createScriptedDesignTab(script), "p1"),
    ).rejects.toThrow("New chat");
  });
});

describe("openConversation", function describeOpenConversation() {
  test("leaves the active conversation in place", async function leavesActiveConversation() {
    const script = createDesignScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(createDeckDocument()),
          version: "v3",
        },
      },
    });

    await design.openConversation(createScriptedDesignTab(script), "p1", "c1");

    const methodNames: string[] = [];

    for (const recordedCall of script.serviceCalls) {
      methodNames.push(recordedCall.methodName);
    }

    expect(methodNames).toEqual(["GetProjectData"]);
  });

  test("moves a closed conversation back into the open list", async function opensClosedConversation() {
    const script = createDesignScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument({
            chats: {},
            closedChats: [{ id: "c2", title: "Old", messages: [] }],
            viewState: { activeChatId: "c1" },
          }),
          version: "v4",
        },
        UpdateProjectData: {},
      },
    });

    await design.openConversation(createScriptedDesignTab(script), "p1", "c2");

    const encoded = getCallField(script, "UpdateProjectData", "data");
    const decoded: unknown = JSON.parse(
      Buffer.from(String(encoded), "base64").toString("utf8"),
    );

    expect(decoded).toMatchObject({
      viewState: { activeChatId: "c2" },
      chats: { c2: { id: "c2" } },
      closedChats: [],
    });
  });
});
