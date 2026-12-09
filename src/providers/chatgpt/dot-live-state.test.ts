import { afterEach, describe, expect, test, vi } from "vitest";
import { parseDotLiveFrame } from "./dot-live-state.ts";
import {
  createCompletedFrame,
  createHeartbeatFrame,
  createInProgressFrame,
  createLiveFrame,
  createUsageFrame,
  testDotIds,
} from "./dot-test-frames.ts";

const roomId = testDotIds.roomId;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseDotLiveFrame", () => {
  test("reads a turn that is in progress", () => {
    expect(parseDotLiveFrame(createInProgressFrame(5), roomId)).toEqual({
      turnStatus: "in_progress",
      isActive: true,
      revision: 5,
    });
  });

  test("reads a turn that is completed", () => {
    expect(parseDotLiveFrame(createCompletedFrame(9), roomId)).toEqual({
      turnStatus: "completed",
      isActive: false,
      revision: 9,
    });
  });

  test("reads a frame the page received as bytes", () => {
    const frameBytes = Buffer.from(createCompletedFrame(2));

    expect(parseDotLiveFrame(frameBytes, roomId)?.turnStatus).toBe("completed");
  });

  test("gives nothing for a thread that is still attaching", () => {
    const attachingFrame = createLiveFrame({
      threads: [{ turnStatus: null, isActive: null }],
    });

    expect(parseDotLiveFrame(attachingFrame, roomId)).toBeNull();
  });

  test("calls a status it does not know other", () => {
    const unknownFrame = createLiveFrame({
      threads: [{ turnStatus: "interrupted", isActive: false }],
    });

    expect(parseDotLiveFrame(unknownFrame, roomId)?.turnStatus).toBe("other");
  });

  test("ignores a frame about another room", () => {
    const foreignFrame = createLiveFrame({ roomId: "some-other-room" });

    expect(parseDotLiveFrame(foreignFrame, roomId)).toBeNull();
  });

  test("reads only the first thread of the room", () => {
    const twoThreadsFrame = createLiveFrame({
      threads: [
        { turnStatus: "in_progress", isActive: true },
        { turnStatus: "completed", isActive: false },
      ],
    });

    expect(parseDotLiveFrame(twoThreadsFrame, roomId)?.turnStatus).toBe(
      "in_progress",
    );
  });

  test.each([
    ["an empty frame", ""],
    ["a frame that is not JSON", "not json calpico-room-live"],
    ["a JSON list", '["calpico-room-live"]'],
    ["a frame with the wrong shape", '{"payload":"calpico-room-live"}'],
    ["a frame with no threads", createLiveFrame({ threads: [] })],
  ])("gives nothing for %s", (_caseName, garbageFrame) => {
    expect(parseDotLiveFrame(garbageFrame, roomId)).toBeNull();
  });

  test("gives nothing for the other frames of the socket, and never reads them", () => {
    const parsing = vi.spyOn(JSON, "parse");

    expect(parseDotLiveFrame(createHeartbeatFrame(), roomId)).toBeNull();
    expect(parseDotLiveFrame(createUsageFrame(), roomId)).toBeNull();
    // The usage frame holds the account's email, so it is dropped before a parse.
    expect(parsing).not.toHaveBeenCalled();
  });

  test("gives nothing for a frame above the size limit", () => {
    const largeFrame = `${createCompletedFrame()}${" ".repeat(300 * 1024)}`;

    expect(parseDotLiveFrame(largeFrame, roomId)).toBeNull();
    expect(parseDotLiveFrame(Buffer.from(largeFrame), roomId)).toBeNull();
  });

  test("never follows a __proto__ field of the frame", () => {
    const polluted = `{"payload":{"type":"calpico-room-live","payload":{"type":"calpico-room-live-state","room_id":"${roomId}","revision":1,"threads":[{"__proto__":{"turn_status":"completed"}}]}}}`;

    expect(parseDotLiveFrame(polluted, roomId)).toBeNull();
    expect(Object.hasOwn(Object.prototype, "turn_status")).toBe(false);
  });

  test("never follows a field of the prototype chain", () => {
    const inheritedStatus = `{"payload":{"payload":{"threads":[{}]}}}`;

    expect(parseDotLiveFrame(inheritedStatus, roomId)).toBeNull();
  });

  test("writes nothing to the console or stderr, even for garbage", () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const stderrWrite = vi.spyOn(process.stderr, "write");

    parseDotLiveFrame("calpico-room-live {", roomId);
    parseDotLiveFrame(createUsageFrame(), roomId);

    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });
});
