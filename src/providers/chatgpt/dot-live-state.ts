// Reads one frame of the websocket that Dot's page keeps open to ChatGPT.
// Among many other frames, the page gets "calpico-room-live-state" frames. They
// say whether Dot's one thread is working on a turn or has finished it.
// A frame that is too large, not JSON, or not about Dot's room gives null.

import type { WebSocketFrame } from "@/browser/playwright-tab.ts";
import { pickOwnField } from "@/providers/chatgpt/own-field.ts";

// The host of the page's own websocket. Frames from any other host are ignored.
export const DOT_SOCKET_HOST = "ws.chatgpt.com";
// Live frames are small. A larger frame is never parsed.
const largestFrameBytes = 256 * 1024;
// Only a frame that names the live room is parsed. The others, such as the
// usage frame that holds the account's email, are dropped without a look.
const liveRoomMarker = "calpico-room-live";
const liveRoomType = "calpico-room-live";
const liveStatusType = "calpico-room-live-state";

export type DotTurnStatus = "in_progress" | "completed" | "other";

export interface DotLiveTurn {
  turnStatus: DotTurnStatus;
  // Dot's own flag for a turn that is still running. Null when it gave none.
  isActive: boolean | null;
  // Counts the frames of one subscription. Null when it gave none.
  revision: number | null;
}

export function parseDotLiveFrame(
  frame: WebSocketFrame,
  roomId: string,
): DotLiveTurn | null {
  const frameBytes = getFrameBytes(frame);
  const isFrameTooLarge = frameBytes > largestFrameBytes;

  if (isFrameTooLarge) return null;

  const frameWords = String(frame);
  const isLiveRoomFrame = frameWords.includes(liveRoomMarker);

  if (isLiveRoomFrame == false) return null;

  let frameFields: unknown;

  try {
    frameFields = JSON.parse(frameWords);
  } catch {
    return null;
  }

  const roomMessage = pickOwnField(frameFields, "payload");
  const isLiveRoomMessage = pickOwnField(roomMessage, "type") == liveRoomType;

  if (isLiveRoomMessage == false) return null;

  const liveStatus = pickOwnField(roomMessage, "payload");
  const isLiveStatus = pickOwnField(liveStatus, "type") == liveStatusType;

  if (isLiveStatus == false) return null;

  const isDotRoom = pickOwnField(liveStatus, "room_id") == roomId;

  if (isDotRoom == false) return null;

  // Dot has one thread. Only the first one is read, so a later thread of the
  // room can never end a turn that is not Dot's.
  const listedThreads = pickOwnField(liveStatus, "threads");
  const hasThreads = Array.isArray(listedThreads) && listedThreads.length > 0;

  if (hasThreads == false) return null;

  const firstThread: unknown = listedThreads[0];
  const turnStatusWords = pickOwnField(firstThread, "turn_status");

  // A thread that is still attaching has no turn status yet.
  if (typeof turnStatusWords != "string") return null;

  return {
    turnStatus: pickTurnStatus(turnStatusWords),
    isActive: pickBoolean(pickOwnField(firstThread, "is_active")),
    revision: pickWholeNumber(pickOwnField(liveStatus, "revision")),
  };
}

function getFrameBytes(frame: WebSocketFrame): number {
  if (typeof frame == "string") return Buffer.byteLength(frame);

  return frame.byteLength;
}

function pickTurnStatus(turnStatusWords: string): DotTurnStatus {
  if (turnStatusWords == "in_progress") return "in_progress";
  if (turnStatusWords == "completed") return "completed";

  return "other";
}

function pickBoolean(candidate: unknown): boolean | null {
  if (typeof candidate == "boolean") return candidate;

  return null;
}

function pickWholeNumber(candidate: unknown): number | null {
  if (Number.isInteger(candidate) == false) return null;

  return Number(candidate);
}
