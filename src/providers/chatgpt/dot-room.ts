// Reads Dot's room from inside the signed-in ChatGPT page, with the page's own
// session. The access token stays in the page. Only the few fields the bridge
// needs are copied out. Ids of accounts, emails and member lists are dropped.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { readOwnField } from "@/common/own-field.ts";
import {
  type ChatGptAttempt,
  getHttpKind,
  tryGetChatGpt,
} from "@/providers/chatgpt/chatgpt-api.ts";

export interface DotRoom {
  dotId: string;
  roomId: string;
  // Who wrote a message is told by this id. It is kept in memory only.
  ownerAccountId: string;
}

export interface DotRoomMessage {
  id: string;
  // When the message was made, in milliseconds since 1970.
  createdAt: number;
  isOurs: boolean;
  words: string;
  choices: string[];
}

// How far back to read. Pages hold 32 messages and come newest first.
export interface DotLookback {
  untilMessageId?: string;
  maxPages: number;
}

export const dotSignedOutMessage =
  "ChatGPT session has no access token. Sign in to chatgpt.com in this Chrome.";

// A room id is put into an address, so only plain id characters pass.
const roomIdPattern = /^[A-Za-z0-9_-]{1,100}$/;
const messagesPerPage = 32;
const largestCursorCharacters = 500;
const largestChoiceCount = 10;
const largestChoiceCharacters = 200;

export function isDotSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message == dotSignedOutMessage;
}

// Dot is the "orbit" assistant in the list. The sidebar names it, so the one
// with that id is taken. A list with a single Dot needs no id to match.
export async function findDotRoom(
  page: ChromeTab,
  dotPageId: string,
): Promise<DotRoom> {
  const dotList = await getDotApi(page, "/backend-api/tbo?limit=5");
  const listedDots = readOwnField(dotList, "items");

  if (Array.isArray(listedDots) == false) {
    throw new Error("ChatGPT sent a Dot list the bridge could not read.");
  }

  const readableDots: DotRoom[] = [];

  for (const listedDot of listedDots) {
    const room = parseDotRoom(listedDot);

    if (room != null) {
      readableDots.push(room);
    }
  }

  const namedDot = readableDots.find(function isNamedDot(room) {
    return room.dotId == dotPageId;
  });

  if (namedDot != null) {
    return await checkRoom(page, namedDot);
  }

  const hasOneDot = readableDots.length == 1;
  const onlyDot = readableDots[0];

  if (hasOneDot && onlyDot != null) {
    return await checkRoom(page, onlyDot);
  }

  throw new Error("ChatGPT did not list one Dot room the bridge could read.");
}

// The room answers with its own id, so an id taken from the list that points
// somewhere else is caught before any message is read.
async function checkRoom(page: ChromeTab, room: DotRoom): Promise<DotRoom> {
  const roomDetails = await getDotApi(
    page,
    `/backend-api/messaging/rooms/${room.roomId}`,
  );
  const isListedRoom = readOwnField(roomDetails, "id") == room.roomId;

  if (isListedRoom == false) {
    throw new Error("ChatGPT's Dot room did not match its Dot list.");
  }

  return room;
}

function parseDotRoom(listedDot: unknown): DotRoom | null {
  const dotId = readOwnField(listedDot, "id");
  const roomId = readOwnField(listedDot, "messaging_room_id");
  const ownerAccountId = readOwnField(listedDot, "owner_account_user_id");
  const isOrbit = readOwnField(listedDot, "aeon_kind") == "orbit";

  if (typeof dotId != "string") {
    return null;
  }

  if (typeof roomId != "string") {
    return null;
  }

  if (typeof ownerAccountId != "string") {
    return null;
  }

  if (isOrbit == false) {
    return null;
  }

  const isRoomIdPlain = roomIdPattern.test(roomId);

  if (isRoomIdPlain == false) {
    return null;
  }

  return { dotId, roomId, ownerAccountId };
}

// Returns the messages oldest first. It reads newest pages first and stops
// when the wanted message is on the page, when the room has no older page, or
// after the page limit.
export async function listRoomMessages(
  page: ChromeTab,
  room: DotRoom,
  lookback: DotLookback,
): Promise<DotRoomMessage[]> {
  let messages: DotRoomMessage[] = [];
  let olderCursor: string | null = null;

  for (let pageNumber = 0; pageNumber < lookback.maxPages; pageNumber += 1) {
    let apiPath = `/backend-api/messaging/rooms/${room.roomId}/messages?limit=${messagesPerPage}`;

    if (olderCursor != null) {
      apiPath += `&before=${encodeURIComponent(olderCursor)}`;
    }

    const listing = await getDotApi(page, apiPath);
    const pageMessages = parseRoomMessages(listing, room.ownerAccountId);

    messages = pageMessages.concat(messages);

    const hasWantedMessage = pageMessages.some(
      function isWantedMessage(message) {
        return message.id == lookback.untilMessageId;
      },
    );

    if (hasWantedMessage) {
      break;
    }

    olderCursor = parseCursor(readOwnField(listing, "prev_cursor"));

    const hasNoOlderPage = olderCursor == null;

    if (hasNoOlderPage) {
      break;
    }
  }

  return messages;
}

function parseCursor(cursor: unknown): string | null {
  if (typeof cursor != "string") {
    return null;
  }

  const isCursorUsable =
    cursor.length > 0 && cursor.length <= largestCursorCharacters;

  if (isCursorUsable == false) {
    return null;
  }

  return cursor;
}

function parseRoomMessages(
  listing: unknown,
  ownerAccountId: string,
): DotRoomMessage[] {
  const listedMessages = readOwnField(listing, "items");

  if (Array.isArray(listedMessages) == false) {
    throw new Error("ChatGPT sent a message list the bridge could not read.");
  }

  const messages: DotRoomMessage[] = [];

  for (const listedMessage of listedMessages) {
    const message = parseRoomMessage(listedMessage, ownerAccountId);

    if (message != null) {
      messages.push(message);
    }
  }

  return messages;
}

function parseRoomMessage(
  listedMessage: unknown,
  ownerAccountId: string,
): DotRoomMessage | null {
  const id = readOwnField(listedMessage, "id");
  const createdWords = readOwnField(listedMessage, "created_at");
  const writerId = readOwnField(listedMessage, "account_user_id");
  const messageParts = readOwnField(listedMessage, "content");
  const messageWords = readOwnField(messageParts, "text");
  const wasDeleted = readOwnField(listedMessage, "deleted_at") != null;

  if (typeof id != "string" || id.length == 0) {
    return null;
  }

  if (typeof createdWords != "string") {
    return null;
  }

  if (wasDeleted) {
    return null;
  }

  const createdAt = Date.parse(createdWords);
  const isCreatedAtReadable = Number.isNaN(createdAt) == false;

  if (isCreatedAtReadable == false) {
    return null;
  }

  let words = "";

  if (typeof messageWords == "string") {
    words = messageWords;
  }

  const messageMetadata = readOwnField(listedMessage, "message_metadata");

  return {
    id,
    createdAt,
    isOurs: writerId == ownerAccountId,
    words,
    choices: parseChoices(readOwnField(messageMetadata, "option_picker")),
  };
}

// The reply chips under a Dot message. The picker is a list of labels, or an
// object that holds that list as "options" or "choices". A label is a string,
// or an object with a "label", "text" or "title".
function parseChoices(optionPicker: unknown): string[] {
  let listedChoices = optionPicker;

  if (Array.isArray(optionPicker) == false) {
    listedChoices = readOwnField(optionPicker, "options");

    if (Array.isArray(listedChoices) == false) {
      listedChoices = readOwnField(optionPicker, "choices");
    }
  }

  if (Array.isArray(listedChoices) == false) {
    return [];
  }

  const choices: string[] = [];

  for (const listedChoice of listedChoices) {
    const choice = parseChoiceLabel(listedChoice);
    const hasChoice = choice != null && choice.length > 0;

    if (hasChoice) {
      choices.push(choice.slice(0, largestChoiceCharacters));
    }

    if (choices.length >= largestChoiceCount) {
      break;
    }
  }

  return choices;
}

function parseChoiceLabel(listedChoice: unknown): string | null {
  if (typeof listedChoice == "string") {
    return listedChoice.trim();
  }

  const labelFieldNames = ["label", "text", "title"];

  for (const labelFieldName of labelFieldNames) {
    const label = readOwnField(listedChoice, labelFieldName);

    if (typeof label == "string") {
      return label.trim();
    }
  }

  return null;
}

// One read from the page. Failures say what stopped, and never carry the
// reply of ChatGPT, which can hold messages.
async function getDotApi(page: ChromeTab, apiPath: string): Promise<unknown> {
  const attempt: ChatGptAttempt = await tryGetChatGpt(page, apiPath);

  switch (attempt.kind) {
    case "session-failed":
      throw new Error(
        `ChatGPT session request failed with HTTP ${attempt.sessionStatus}`,
      );
    case "signed-out":
      throw new Error(dotSignedOutMessage);
    case "unreachable":
      throw new Error(`ChatGPT could not be reached: ${attempt.reason}`);
    case "answered":
      return parseAnsweredFields(attempt.http.status, attempt.http.bodyText);
  }
}

function parseAnsweredFields(httpStatus: number, httpWords: string): unknown {
  const httpKind = getHttpKind(httpStatus);

  if (httpKind == "rate-limited") {
    throw new Error(`ChatGPT limited the requests (HTTP ${httpStatus}).`);
  }

  if (httpKind == "failed") {
    throw new Error(`ChatGPT answered HTTP ${httpStatus}.`);
  }

  try {
    return JSON.parse(httpWords);
  } catch {
    throw new Error("ChatGPT sent a reply that was not JSON.");
  }
}
