import { afterEach, describe, expect, test, vi } from "vitest";
import { type DotFrameHearing, parseDotFrame } from "./dot-live-state.ts";
import {
  createAttachingFrame,
  createCompletedFrame,
  createFrame,
  createHeartbeatEvent,
  createHeartbeatFrame,
  createInProgressFrame,
  createLiveErrorFrame,
  createLiveFrame,
  createUsageFrame,
  testDotIds,
} from "./dot-test-frames.ts";

const roomId = testDotIds.roomId;

function pickTurnStatus(hearings: DotFrameHearing[]): string | null {
  const hearing = hearings[0];

  if (hearing == null || hearing.kind != "turn") {
    return null;
  }

  return hearing.turn.turnStatus;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseDotFrame", () => {
  test("reads a turn that is in progress", () => {
    expect(parseDotFrame(createInProgressFrame(5), roomId)).toEqual([
      {
        kind: "turn",
        turn: { turnStatus: "in_progress", isActive: true, revision: 5 },
      },
    ]);
  });

  test("reads a turn that is completed", () => {
    expect(parseDotFrame(createCompletedFrame(9), roomId)).toEqual([
      {
        kind: "turn",
        turn: { turnStatus: "completed", isActive: false, revision: 9 },
      },
    ]);
  });

  test("reads a frame the page received as bytes", () => {
    const frameBytes = Buffer.from(createCompletedFrame(2));

    expect(pickTurnStatus(parseDotFrame(frameBytes, roomId))).toBe("completed");
  });

  test("reads a thread that is still attaching as no turn", () => {
    expect(parseDotFrame(createAttachingFrame(4), roomId)).toEqual([
      {
        kind: "turn",
        turn: { turnStatus: "none", isActive: null, revision: 4 },
      },
    ]);
  });

  test("reads a live error of Dot's room as no turn, not as unknown", () => {
    expect(parseDotFrame(createLiveErrorFrame(6), roomId)).toEqual([
      {
        kind: "turn",
        turn: { turnStatus: "none", isActive: null, revision: 6 },
      },
    ]);
  });

  test("reads a heartbeat of Dot's room by its kind only", () => {
    expect(parseDotFrame(createHeartbeatFrame(), roomId)).toEqual([
      { kind: "heartbeat" },
    ]);
  });

  test("ignores a heartbeat of another room", () => {
    expect(parseDotFrame(createHeartbeatFrame(), "some-other-room")).toEqual(
      [],
    );
  });

  test("ignores a live error of another room", () => {
    expect(parseDotFrame(createLiveErrorFrame(), "some-other-room")).toEqual(
      [],
    );
  });

  test("calls a status it does not know other", () => {
    const unknownFrame = createLiveFrame({
      threads: [{ turnStatus: "interrupted", isActive: false }],
    });

    expect(pickTurnStatus(parseDotFrame(unknownFrame, roomId))).toBe("other");
  });

  test("ignores a frame about another room", () => {
    const foreignFrame = createLiveFrame({ roomId: "some-other-room" });

    expect(parseDotFrame(foreignFrame, roomId)).toEqual([]);
  });

  test("reads only the first thread of the room", () => {
    const twoThreadsFrame = createLiveFrame({
      threads: [
        { turnStatus: "in_progress", isActive: true },
        { turnStatus: "completed", isActive: false },
      ],
    });

    expect(pickTurnStatus(parseDotFrame(twoThreadsFrame, roomId))).toBe(
      "in_progress",
    );
  });

  test.each([
    ["an empty frame", ""],
    ["a frame that is not JSON", "not json calpico-room-live"],
    ["a JSON list of words", '["calpico-room-live"]'],
    ["a frame with the wrong shape", '{"payload":"calpico-room-live"}'],
    ["a frame with no threads", createLiveFrame({ threads: [] })],
  ])("gives nothing for %s", (_caseName, garbageFrame) => {
    expect(parseDotFrame(garbageFrame, roomId)).toEqual([]);
  });

  test("gives nothing for the other frames of the socket, and never reads them", () => {
    const parsing = vi.spyOn(JSON, "parse");

    expect(parseDotFrame(createUsageFrame(), roomId)).toEqual([]);
    // The usage frame holds the account's email, so it is dropped before a parse.
    expect(parsing).not.toHaveBeenCalled();
  });

  test("gives nothing for a frame above the size limit", () => {
    const largeFrame = `${createCompletedFrame()}${" ".repeat(300 * 1024)}`;

    expect(parseDotFrame(largeFrame, roomId)).toEqual([]);
    expect(parseDotFrame(Buffer.from(largeFrame), roomId)).toEqual([]);
  });

  test("never follows a __proto__ field of the frame", () => {
    const polluted = `{"payload":{"type":"calpico-room-live","payload":{"type":"calpico-room-live-state","room_id":"${roomId}","revision":1,"threads":[{"__proto__":{"turn_status":"completed"}}]}}}`;

    // The inherited "completed" is never followed: the thread has no turn.
    expect(pickTurnStatus(parseDotFrame(polluted, roomId))).toBe("none");
    expect(Object.hasOwn(Object.prototype, "turn_status")).toBe(false);
  });

  test("never follows a field of the prototype chain", () => {
    const inheritedStatus = `{"payload":{"payload":{"threads":[{}]}}}`;

    expect(parseDotFrame(inheritedStatus, roomId)).toEqual([]);
  });

  test("hears every event of one frame, in order", () => {
    const heartbeatEvent = createHeartbeatEvent(roomId);
    const liveEvent = JSON.parse(createCompletedFrame(3))[0];
    const twoEventsFrame = createFrame([heartbeatEvent, liveEvent]);

    expect(parseDotFrame(twoEventsFrame, roomId)).toEqual([
      { kind: "heartbeat" },
      {
        kind: "turn",
        turn: { turnStatus: "completed", isActive: false, revision: 3 },
      },
    ]);
  });

  test("hears only the events of Dot's room in a frame of several", () => {
    const foreignEvent = createHeartbeatEvent("some-other-room");
    const dotEvent = createHeartbeatEvent(roomId);
    const mixedFrame = createFrame([foreignEvent, dotEvent]);

    expect(parseDotFrame(mixedFrame, roomId)).toEqual([{ kind: "heartbeat" }]);
  });

  test("still reads a frame that is one event and not an array", () => {
    const singleEvent = JSON.stringify(createHeartbeatEvent(roomId));

    expect(parseDotFrame(singleEvent, roomId)).toEqual([{ kind: "heartbeat" }]);
  });

  test("skips an array member that is not an event, without throwing", () => {
    const oddFrame = createFrame([
      "calpico-room-live",
      7,
      null,
      createHeartbeatEvent(roomId),
    ]);

    expect(parseDotFrame(oddFrame, roomId)).toEqual([{ kind: "heartbeat" }]);
  });

  test("writes nothing to the console or stderr, even for garbage", () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const stderrWrite = vi.spyOn(process.stderr, "write");

    parseDotFrame("calpico-room-live {", roomId);
    parseDotFrame(createUsageFrame(), roomId);

    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });
});
