import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatGptAttempt } from "./chatgpt-api.ts";
import {
  dotSignedOutMessage,
  findDotRoom,
  isDotSignedOutError,
  listRoomMessages,
} from "./dot-room.ts";
import { createApiMessage, testDotIds } from "./dot-test-frames.ts";

type ApiRoutes = Record<string, ChatGptAttempt>;

// A page that answers each read by its address, the way ChatGPT's backend does.
function createApiTab(routes: ApiRoutes, askedPaths: string[] = []): ChromeTab {
  return createIdleTab({
    async evaluate<Argument, Expected>(
      _browserFunction: (argument: Argument) => Expected | Promise<Expected>,
      argument?: Argument,
    ): Promise<Expected> {
      const apiPath = String(Reflect.get(argument as object, "apiPath"));

      askedPaths.push(apiPath);

      const answer = routes[apiPath] ?? {
        kind: "answered",
        http: { status: 404, bodyText: "{}" },
      };

      return answer as Expected;
    },
  });
}

function answerJson(fields: unknown): ChatGptAttempt {
  return {
    kind: "answered",
    http: { status: 200, bodyText: JSON.stringify(fields) },
  };
}

function createDotListing(overrides: Record<string, unknown> = {}) {
  return {
    id: testDotIds.dotId,
    messaging_room_id: testDotIds.roomId,
    owner_account_user_id: testDotIds.ownerAccountId,
    aeon_kind: "orbit",
    ...overrides,
  };
}

const roomPath = `/backend-api/messaging/rooms/${testDotIds.roomId}`;
const listPath = "/backend-api/tbo?limit=5";

describe("findDotRoom", () => {
  test("finds Dot's room by the sidebar id and keeps only the ids it needs", async () => {
    const tab = createApiTab({
      [listPath]: answerJson({
        items: [
          createDotListing({
            id: "another-dot",
            messaging_room_id: "another-room",
          }),
          createDotListing({ email: "someone@example.test" }),
        ],
      }),
      [roomPath]: answerJson({ id: testDotIds.roomId, members: [] }),
    });

    const room = await findDotRoom(tab, testDotIds.dotId);

    expect(room).toEqual({
      dotId: testDotIds.dotId,
      roomId: testDotIds.roomId,
      ownerAccountId: testDotIds.ownerAccountId,
    });
  });

  test("takes the only Dot when the sidebar id is not in the list", async () => {
    const tab = createApiTab({
      [listPath]: answerJson({ items: [createDotListing()] }),
      [roomPath]: answerJson({ id: testDotIds.roomId }),
    });

    const room = await findDotRoom(tab, "some-sidebar-id");

    expect(room.roomId).toBe(testDotIds.roomId);
  });

  test.each([
    ["a slash", "room/../../x"],
    ["two dots and a slash", "../x"],
    ["a query", "room?x=1"],
    ["a space", "room id"],
    ["a very long id", "r".repeat(101)],
  ])(
    "refuses a room id with %s, before any message is read",
    async (_name, badRoomId) => {
      const askedPaths: string[] = [];
      const tab = createApiTab(
        {
          [listPath]: answerJson({
            items: [createDotListing({ messaging_room_id: badRoomId })],
          }),
        },
        askedPaths,
      );

      await expect(findDotRoom(tab, testDotIds.dotId)).rejects.toThrow(
        "did not list one Dot room",
      );
      expect(askedPaths).toEqual([listPath]);
    },
  );

  test("refuses a room whose own id differs from the list", async () => {
    const tab = createApiTab({
      [listPath]: answerJson({ items: [createDotListing()] }),
      [roomPath]: answerJson({ id: "a-different-room" }),
    });

    await expect(findDotRoom(tab, testDotIds.dotId)).rejects.toThrow(
      "did not match its Dot list",
    );
  });

  test("ignores a listing that is not Dot", async () => {
    const tab = createApiTab({
      [listPath]: answerJson({
        items: [createDotListing({ aeon_kind: "assistant" })],
      }),
    });

    await expect(findDotRoom(tab, testDotIds.dotId)).rejects.toThrow(
      "did not list one Dot room",
    );
  });

  test("says signed out, and tells a signed-out error from other errors", async () => {
    const tab = createApiTab({ [listPath]: { kind: "signed-out" } });
    const failure = await findDotRoom(tab, testDotIds.dotId).catch(
      function keepFailure(error: unknown) {
        return error;
      },
    );

    expect(isDotSignedOutError(failure)).toBe(true);
    expect((failure as Error).message).toBe(dotSignedOutMessage);
    expect(isDotSignedOutError(new Error("other"))).toBe(false);
  });

  test.each([
    [
      { kind: "answered", http: { status: 429, bodyText: "{}" } },
      "limited the requests",
    ],
    [
      {
        kind: "answered",
        http: { status: 500, bodyText: "someone@example.test" },
      },
      "HTTP 500.",
    ],
    [
      {
        kind: "answered",
        http: { status: 200, bodyText: "<html>not json</html>" },
      },
      "not JSON",
    ],
    [
      { kind: "unreachable", reason: "network down" },
      "could not be reached: network down",
    ],
    [{ kind: "session-failed", sessionStatus: 403 }, "HTTP 403"],
  ] as const)(
    "reports %j without the reply of ChatGPT",
    async (attempt, message) => {
      const tab = createApiTab({ [listPath]: attempt });
      const failure = await findDotRoom(tab, testDotIds.dotId).catch(
        function keepFailure(error: unknown) {
          return error;
        },
      );

      expect((failure as Error).message).toContain(message);
      expect((failure as Error).message).not.toContain("someone@example.test");
    },
  );
});

describe("listRoomMessages", () => {
  const room = {
    dotId: testDotIds.dotId,
    roomId: testDotIds.roomId,
    ownerAccountId: testDotIds.ownerAccountId,
  };
  const messagesPath = `${roomPath}/messages?limit=32`;

  test("maps messages to the few fields needed, and tells ours from Dot's", async () => {
    const tab = createApiTab({
      [messagesPath]: answerJson({
        items: [
          createApiMessage("m1", true, "Our words", 1_000),
          createApiMessage("m2", false, "Dot words", 2_000, {
            option_picker: { options: ["Thanks", { label: "Show it" }, 7] },
          }),
        ],
        prev_cursor: null,
      }),
    });

    const messages = await listRoomMessages(tab, room, { maxPages: 1 });

    expect(messages).toEqual([
      {
        id: "m1",
        createdAt: 1_000,
        isOurs: true,
        words: "Our words",
        choices: [],
      },
      {
        id: "m2",
        createdAt: 2_000,
        isOurs: false,
        words: "Dot words",
        choices: ["Thanks", "Show it"],
      },
    ]);
    expect(JSON.stringify(messages)).not.toContain(testDotIds.ownerAccountId);
  });

  test("skips a deleted message and one that cannot be read", async () => {
    const deleted = {
      ...createApiMessage("gone", false, "x", 1),
      deleted_at: "2026-01-01",
    };
    const tab = createApiTab({
      [messagesPath]: answerJson({
        items: [
          deleted,
          { id: "no-time", content: { text: "x" } },
          "not an object",
          createApiMessage("kept", false, "kept words", 5),
        ],
      }),
    });

    const messages = await listRoomMessages(tab, room, { maxPages: 1 });

    expect(messages.map((message) => message.id)).toEqual(["kept"]);
  });

  test("pages back with an encoded cursor until the wanted message shows", async () => {
    const askedPaths: string[] = [];
    const cursor = "cursor/with?odd&chars";
    const tab = createApiTab(
      {
        [messagesPath]: answerJson({
          items: [createApiMessage("m3", false, "three", 3)],
          prev_cursor: cursor,
        }),
        [`${messagesPath}&before=${encodeURIComponent(cursor)}`]: answerJson({
          items: [
            createApiMessage("m1", true, "one", 1),
            createApiMessage("m2", false, "two", 2),
          ],
          prev_cursor: "older",
        }),
      },
      askedPaths,
    );

    const messages = await listRoomMessages(tab, room, {
      untilMessageId: "m1",
      maxPages: 5,
    });

    expect(messages.map((message) => message.id)).toEqual(["m1", "m2", "m3"]);
    expect(askedPaths).toHaveLength(2);
    expect(askedPaths[1]).toContain("before=cursor%2Fwith%3Fodd%26chars");
  });

  test("stops at the page limit", async () => {
    const askedPaths: string[] = [];
    const tab = createApiTab(
      {
        [messagesPath]: answerJson({
          items: [createApiMessage("m2", false, "two", 2)],
          prev_cursor: "older",
        }),
        [`${messagesPath}&before=older`]: answerJson({
          items: [createApiMessage("m1", false, "one", 1)],
          prev_cursor: "older",
        }),
      },
      askedPaths,
    );

    await listRoomMessages(tab, room, { untilMessageId: "never", maxPages: 2 });

    expect(askedPaths).toHaveLength(2);
  });

  test("stops when a cursor is too long to be a cursor", async () => {
    const askedPaths: string[] = [];
    const tab = createApiTab(
      {
        [messagesPath]: answerJson({
          items: [createApiMessage("m1", false, "one", 1)],
          prev_cursor: "c".repeat(501),
        }),
      },
      askedPaths,
    );

    await listRoomMessages(tab, room, { untilMessageId: "never", maxPages: 5 });

    expect(askedPaths).toHaveLength(1);
  });

  test("refuses a list that is not a list", async () => {
    const tab = createApiTab({ [messagesPath]: answerJson({ items: "oops" }) });

    await expect(listRoomMessages(tab, room, { maxPages: 1 })).rejects.toThrow(
      "message list the bridge could not read",
    );
  });
});
