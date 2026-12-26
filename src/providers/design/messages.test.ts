// Checks sending a message and waiting for the reply.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  CHAT_COMPOSER,
  createDeckDocument,
  createDesignScript,
  createScriptedDesignTab,
  encodeProjectDocument,
  PROJECT_URL,
  STOP_CONTROL,
} from "@/providers/design/fake-design-tab.ts";

const CHAT_SEND = '[data-testid="chat-send-button"]';

describe("sendMessage", function describeSendMessage() {
  test("fills the composer and clicks send", async function fillsComposerAndSends() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER],
      replies: {
        GetProjectData: {
          data: encodeProjectDocument({ chats: {}, closedChats: [] }),
          version: "v1",
        },
      },
    });
    const sent = await design.sendMessage(
      createScriptedDesignTab(script),
      "p1",
      "Hello",
    );

    expect(sent).toEqual({ projectId: "p1", message: "Hello" });
    expect(script.filled).toEqual(["Hello"]);
    expect(script.clicked).toEqual([CHAT_SEND]);
  });

  test("throws when the composer is missing", async function throwsWhenComposerMissing() {
    const script = createDesignScript();

    await expect(
      design.sendMessage(createScriptedDesignTab(script), "p1", "Hello"),
    ).rejects.toThrow("composer");
  });

  test("sends nothing while a turn is running", async function sendsNothingWhileTurnRunning() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER, STOP_CONTROL],
    });

    await expect(
      design.sendMessage(createScriptedDesignTab(script), "p1", "Hello"),
    ).rejects.toThrow("running a turn");
    expect(script.filled).toEqual([]);
    expect(script.clicked).toEqual([]);
  });
});

describe("sendMessage wait", function describeSendMessageWait() {
  test("returns the assistant reply after the turn", async function returnsAssistantReply() {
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
                c1: {
                  id: "c1",
                  title: "Deck chat",
                  messages: [
                    { id: "m1", role: "user", content: "Hello" },
                    { id: "m2", role: "assistant", content: "Done" },
                    { id: "m3", role: "assistant", content: "Ready" },
                  ],
                },
              },
              closedChats: [],
              viewState: { activeChatId: "c1" },
            }),
            version: "v2",
          },
        ],
      },
    });
    const sent = await design.sendMessage(
      createScriptedDesignTab(script),
      "p1",
      "Hello",
      { waitMilliseconds: 5_000 },
    );

    expect(sent.replyCopy).toBe("Ready");
  });
});
