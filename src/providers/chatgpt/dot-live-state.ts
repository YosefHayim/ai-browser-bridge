// Reads one frame of the websocket that Dot's page keeps open to ChatGPT.
// Three kinds of frame matter:
//   - "calpico-room-live-state" says whether Dot's one thread works on a turn.
//     A thread that is still attaching has no turn yet, and counts as no turn.
//   - "calpico-room-live-error" says the live feed is not available now. While
//     Dot is idle the page cycles between a state and this error every few
//     seconds. It counts as no turn, never as unknown.
//   - "calpico-is-responding-heartbeat" comes about every 2 seconds for as long
//     as Dot works, and stops when the work ends. Only its kind and room are read.
// A frame is a JSON array of events. Each event of Dot's room is heard, in
// order. A frame that is too large, not JSON, or not about Dot's room gives
// no hearing.

import type { WebSocketFrame } from "@/browser/playwright-tab.ts";
import { readOwnField } from "@/common/own-field.ts";

// The host of the page's own websocket. Frames from any other host are ignored.
export const DOT_SOCKET_HOST = "ws.chatgpt.com";
// Live frames are small. A larger frame is never parsed.
const largestFrameBytes = 256 * 1024;
// Only a frame that names a live room or a heartbeat is parsed. The others,
// such as the usage frame that holds the account's email, are dropped without
// a look.
const liveRoomMarker = "calpico-room-live";
const heartbeatMarker = "calpico-is-responding-heartbeat";
const liveRoomType = "calpico-room-live";
const liveStatusType = "calpico-room-live-state";
const liveErrorType = "calpico-room-live-error";

// "none" is a turn that has not started, as when the thread is attaching or
// the live feed gave an error.
export type DotTurnStatus = "in_progress" | "completed" | "none" | "other";

export interface DotLiveTurn {
  turnStatus: DotTurnStatus;
  // Dot's own flag for a turn that is still running. Null when it gave none.
  isActive: boolean | null;
  // Counts the frames of one subscription. Null when it gave none.
  revision: number | null;
}

export type DotFrameHearing =
  | { kind: "turn"; turn: DotLiveTurn }
  | { kind: "heartbeat" };

export function parseDotFrame(
  frame: WebSocketFrame,
  roomId: string,
): DotFrameHearing[] {
  const frameBytes = getFrameBytes(frame);
  const isFrameTooLarge = frameBytes > largestFrameBytes;

  if (isFrameTooLarge) {
    return [];
  }

  const frameWords = String(frame);
  const isLiveRoomFrame = frameWords.includes(liveRoomMarker);
  const isHeartbeatFrame = frameWords.includes(heartbeatMarker);
  const isFrameWeRead = isLiveRoomFrame || isHeartbeatFrame;

  if (isFrameWeRead == false) {
    return [];
  }

  let frameFields: unknown;

  try {
    frameFields = JSON.parse(frameWords);
  } catch {
    return [];
  }

  // The page sends an array of events. A single event is read the same way.
  let frameEvents: unknown[] = [frameFields];

  if (Array.isArray(frameFields)) {
    frameEvents = frameFields;
  }

  const hearings: DotFrameHearing[] = [];

  for (const frameEvent of frameEvents) {
    const hearing = parseDotEvent(frameEvent, roomId);

    if (hearing != null) {
      hearings.push(hearing);
    }
  }

  return hearings;
}

function parseDotEvent(
  frameEvent: unknown,
  roomId: string,
): DotFrameHearing | null {
  const roomMessage = readOwnField(frameEvent, "payload");
  const messageType = readOwnField(roomMessage, "type");

  if (messageType == heartbeatMarker) {
    return parseHeartbeat(roomMessage, roomId);
  }

  if (messageType != liveRoomType) {
    return null;
  }

  const liveStatus = readOwnField(roomMessage, "payload");
  const statusType = readOwnField(liveStatus, "type");
  const isDotRoom = readOwnField(liveStatus, "room_id") == roomId;

  if (isDotRoom == false) {
    return null;
  }

  const revision = parseWholeNumber(readOwnField(liveStatus, "revision"));

  if (statusType == liveErrorType) {
    return {
      kind: "turn",
      turn: { turnStatus: "none", isActive: null, revision },
    };
  }

  if (statusType != liveStatusType) {
    return null;
  }

  // Dot has one thread. Only the first one is read, so a later thread of the
  // room can never end a turn that is not Dot's.
  const listedThreads = readOwnField(liveStatus, "threads");
  const hasThreads = Array.isArray(listedThreads) && listedThreads.length > 0;

  if (hasThreads == false) {
    return null;
  }

  const firstThread: unknown = listedThreads[0];
  const turnStatusWords = readOwnField(firstThread, "turn_status");

  // A thread that is still attaching has no turn status yet.
  if (typeof turnStatusWords != "string") {
    return {
      kind: "turn",
      turn: { turnStatus: "none", isActive: null, revision },
    };
  }

  return {
    kind: "turn",
    turn: {
      turnStatus: parseTurnStatus(turnStatusWords),
      isActive: parseBoolean(readOwnField(firstThread, "is_active")),
      revision,
    },
  };
}

// The heartbeat holds the room in its own payload. Nothing else of it is read.
function parseHeartbeat(
  roomMessage: unknown,
  roomId: string,
): DotFrameHearing | null {
  const heartbeatFields = readOwnField(roomMessage, "payload");
  const isDotRoom = readOwnField(heartbeatFields, "room_id") == roomId;

  if (isDotRoom == false) {
    return null;
  }

  return { kind: "heartbeat" };
}

function getFrameBytes(frame: WebSocketFrame): number {
  if (typeof frame == "string") {
    return Buffer.byteLength(frame);
  }

  return frame.byteLength;
}

function parseTurnStatus(turnStatusWords: string): DotTurnStatus {
  if (turnStatusWords == "in_progress") {
    return "in_progress";
  }

  if (turnStatusWords == "completed") {
    return "completed";
  }

  return "other";
}

function parseBoolean(candidate: unknown): boolean | null {
  if (typeof candidate == "boolean") {
    return candidate;
  }

  return null;
}

function parseWholeNumber(candidate: unknown): number | null {
  if (Number.isInteger(candidate) == false) {
    return null;
  }

  return Number(candidate);
}
