// Reads a ChatGPT conversation from ChatGPT's saved copy instead of the page.
// The saved copy keeps the markdown, so headings and lists survive, and one request reads it all.

import { type ChromeTab, isNavigationError } from "@/browser/playwright-tab.ts";
import { pickConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import {
  type ChatGptAttempt,
  type ChatGptHttp,
  tryGetChatGpt,
} from "./chatgpt-api.ts";
import {
  findConversationId,
  listConversations,
  pickExactConversationId,
  unsavedConversationPrefix,
} from "./chatgpt-conversations.ts";
import { addFailedReply, type PageTurn } from "./chatgpt-page-thread.ts";
import {
  getConversationApiPath,
  getConversationFields,
} from "./conversation-http.ts";
import { getFailedReply } from "./failed-reply.ts";
import {
  isImageAssetPart,
  parseMessageFields,
  pickStringField,
} from "./message-fields.ts";

interface GatheredAnswer {
  parts: string[];
  imageCount: number;
  isReplying: boolean;
}

// The newest reply on the shown branch: still on its way, or over with the
// words it shows. A finished reply that was only tool work has no words.
// no-prompt: ChatGPT saved the chat before its first prompt.
export type NewestReply =
  | { kind: "waiting"; prompt: string }
  | { kind: "done"; prompt: string; answer: string }
  | { kind: "no-prompt" };

// A real chat stays far below this, so a longer chain means a broken copy.
const longestMessageChain = 100_000;

// The saved copy does not keep a failed reply, so the open tab of this
// conversation, when the caller found one, adds the error it shows.
export async function getSavedThread(
  page: ChromeTab,
  conversationId: string,
  chatTab: ChromeTab | null,
): Promise<PageTurn[]> {
  const conversationFields = await getConversationFields(
    page,
    conversationId,
    "thread",
  );
  const turns = pickSavedTurns(conversationFields);

  if (chatTab == null) {
    return turns;
  }

  const failedReply = await getFailedReply(chatTab, false);

  if (failedReply != null) {
    addFailedReply(turns, failedReply);
  }

  return turns;
}

export function pickLastAnswer(
  turns: readonly PageTurn[],
  siteLabel: string,
): PageTurn {
  const lastTurn = turns.at(-1);
  const isAnswerMissing = lastTurn == null || lastTurn.speaker == "You";

  if (isAnswerMissing) {
    throw new Error(`${siteLabel} has not answered the last prompt yet.`);
  }

  const isFailed = lastTurn.status == "failed";

  if (isFailed) {
    throw new Error(`${siteLabel} failed to reply: ${lastTurn.error}`);
  }

  return lastTurn;
}

// ChatGPT saves one answer as several messages: tool calls, hidden thinking,
// and sometimes a long answer split in two. Those messages become one turn.
// A hidden message adds no words whoever wrote it: a long answer can end with a
// hidden copy of its own second half, which the page never shows.
export function pickSavedTurns(
  conversationFields: Record<string, unknown>,
): PageTurn[] {
  const turns: PageTurn[] = [];
  let openAnswer: GatheredAnswer | undefined;

  for (const message of listBranchMessages(conversationFields)) {
    const role = pickRole(message);
    const isHidden = isHiddenMessage(message);

    if (role == "system") {
      continue;
    }

    if (role == "user" && isHidden) {
      continue;
    }

    if (role == "user") {
      // A newer prompt means the answer before it is over, whatever it ended on.
      if (openAnswer != null) {
        openAnswer.isReplying = false;
      }

      addAnswerTurn(turns, openAnswer);
      openAnswer = undefined;

      const prompt = pickMessageWording(message);
      const hasPrompt = prompt.length > 0;

      if (hasPrompt) {
        turns.push({ speaker: "You", text: prompt });
      }

      continue;
    }

    if (openAnswer == null) {
      openAnswer = { parts: [], imageCount: 0, isReplying: false };
    }

    // Only the newest message counts: a finished answer can still hold an
    // older tool call that ChatGPT left marked in progress.
    openAnswer.isReplying = isAnswerStillComing(message);

    // A hidden message still says whether ChatGPT is working, but its words stay out.
    const answerPart = pickShownAnswerWords(message);
    const hasAnswerPart = answerPart.length > 0;

    if (hasAnswerPart) {
      openAnswer.parts.push(answerPart);
    }

    openAnswer.imageCount += countShownImages(message);
  }

  addAnswerTurn(turns, openAnswer);

  return turns;
}

// Reads where the newest prompt stands from the saved copy alone. Only the
// newest message says whether ChatGPT is still working, as in pickSavedTurns.
export function pickNewestReply(
  conversationFields: Record<string, unknown>,
): NewestReply {
  let newestPrompt: string | undefined;
  let answerMessages: object[] = [];

  for (const message of listBranchMessages(conversationFields)) {
    const role = pickRole(message);

    if (role == "system") {
      continue;
    }

    if (role == "user") {
      if (isHiddenMessage(message)) {
        continue;
      }

      newestPrompt = pickMessageWording(message);
      answerMessages = [];

      continue;
    }

    answerMessages.push(message);
  }

  if (newestPrompt == null) {
    return { kind: "no-prompt" };
  }

  const newestMessage = answerMessages.at(-1);
  const isWaiting = newestMessage == null || isAnswerStillComing(newestMessage);

  if (isWaiting) {
    return { kind: "waiting", prompt: newestPrompt };
  }

  const answerParts: string[] = [];
  let imageCount = 0;

  for (const message of answerMessages) {
    const answerPart = pickShownAnswerWords(message);
    const hasAnswerPart = answerPart.length > 0;

    if (hasAnswerPart) {
      answerParts.push(answerPart);
    }

    imageCount += countShownImages(message);
  }

  const isImageOnlyAnswer = answerParts.length == 0 && imageCount > 0;

  if (isImageOnlyAnswer) {
    answerParts.push(describeImageAnswer(imageCount));
  }

  return {
    kind: "done",
    prompt: newestPrompt,
    answer: answerParts.join("\n\n"),
  };
}

// The ids of the prompts the page shows on the current branch. A detached ask
// compares them before and after sending to prove ChatGPT saved the new one.
export function listVisiblePromptIds(
  conversationFields: Record<string, unknown>,
): string[] {
  const promptIds: string[] = [];

  for (const message of listBranchMessages(conversationFields)) {
    const isVisiblePrompt =
      pickRole(message) == "user" && isHiddenMessage(message) == false;

    if (isVisiblePrompt == false) {
      continue;
    }

    const promptId = pickStringField(Reflect.get(message, "id"));

    if (promptId != null) {
      promptIds.push(promptId);
    }
  }

  return promptIds;
}

export async function findSavedConversationId(
  page: ChromeTab,
  query: string | undefined,
): Promise<string> {
  const isQueryGiven = query != null && query.trim().length > 0;
  // A chat ChatGPT has not saved yet is in no sidebar, so its id stays as typed.
  const isUnsavedConversation =
    isQueryGiven && query.trim().startsWith(unsavedConversationPrefix);

  if (isUnsavedConversation) {
    return query.trim();
  }

  if (isQueryGiven) {
    const exactConversationId = pickExactConversationId(query);

    if (exactConversationId != null) {
      return exactConversationId;
    }

    return findConversationId(await listConversations(page), query);
  }

  const openConversationId = pickConversationIdFromUrl(page.url());

  if (openConversationId == null) {
    throw new Error("Open a conversation or pass its id.");
  }

  return openConversationId;
}

// The saved copy keeps every branch of every edit. The shown branch runs
// from current_node back through each parent, so it is read newest first.
function listBranchMessages(
  conversationFields: Record<string, unknown>,
): object[] {
  const messageTree = conversationFields["mapping"];
  const currentNodeId = conversationFields["current_node"];
  const isTreeObject =
    typeof messageTree == "object" &&
    messageTree != null &&
    Array.isArray(messageTree) == false;

  if (isTreeObject == false || typeof currentNodeId != "string") {
    throw new Error("ChatGPT chat did not include messages.");
  }

  const seenNodeIds = new Set<string>();
  const newestFirst: object[] = [];
  let nodeId: string | undefined = currentNodeId;

  while (nodeId != null) {
    const isLoop = seenNodeIds.has(nodeId);

    if (isLoop) {
      throw new Error("ChatGPT chat messages loop back.");
    }

    const isChainTooLong = seenNodeIds.size >= longestMessageChain;

    if (isChainTooLong) {
      throw new Error("ChatGPT chat has too many messages.");
    }

    seenNodeIds.add(nodeId);

    const hasNode = Object.hasOwn(messageTree, nodeId);

    if (hasNode == false) {
      throw new Error("ChatGPT chat points to a missing message.");
    }

    const node: unknown = Reflect.get(messageTree, nodeId);

    if (typeof node != "object" || node == null) {
      throw new Error("ChatGPT chat has a message it could not read.");
    }

    const message: unknown = Reflect.get(node, "message");
    const hasMessage = typeof message == "object" && message != null;

    if (hasMessage) {
      newestFirst.push(message);
    }

    nodeId = pickStringField(Reflect.get(node, "parent"));
  }

  return newestFirst.reverse();
}

function addAnswerTurn(
  turns: PageTurn[],
  openAnswer: GatheredAnswer | undefined,
): void {
  if (openAnswer == null) {
    return;
  }

  const isAnswerEmpty = openAnswer.parts.length == 0;
  const hasImages = openAnswer.imageCount > 0;

  // A finished answer with no words and no image was only tool work, so nothing shows.
  if (isAnswerEmpty && hasImages == false && openAnswer.isReplying == false) {
    return;
  }

  const answerParts = [...openAnswer.parts];

  // An image answer often has no words, so it names its images instead.
  if (isAnswerEmpty && hasImages) {
    answerParts.push(describeImageAnswer(openAnswer.imageCount));
  }

  const answerTurn: PageTurn = {
    speaker: "ChatGPT",
    text: answerParts.join("\n\n"),
    status: "done",
  };

  if (openAnswer.isReplying) {
    answerTurn.status = "replying";
  }

  turns.push(answerTurn);
}

// The images ChatGPT made in this message. A prompt's own pictures and a
// hidden message's parts are not part of the answer.
function countShownImages(message: object): number {
  const isAnswerMessage =
    pickRole(message) != "user" && isHiddenMessage(message) == false;

  if (isAnswerMessage == false) {
    return 0;
  }

  const messageWording: unknown = Reflect.get(message, "content");

  if (typeof messageWording != "object" || messageWording == null) {
    return 0;
  }

  const parts: unknown = Reflect.get(messageWording, "parts");

  if (Array.isArray(parts) == false) {
    return 0;
  }

  const filteringImageParts = parts.filter(isImageAssetPart);

  return filteringImageParts.length;
}

// Stands in for the words of an answer that is only images. The images
// themselves are saved with bridge download.
function describeImageAnswer(imageCount: number): string {
  if (imageCount == 1) {
    return "[1 image]";
  }

  return `[${imageCount} images]`;
}

function pickRole(message: object): string | undefined {
  const author: unknown = Reflect.get(message, "author");

  if (typeof author != "object" || author == null) {
    return undefined;
  }

  return pickStringField(Reflect.get(author, "role"));
}

function isHiddenMessage(message: object): boolean {
  const metadata: unknown = Reflect.get(message, "metadata");

  if (typeof metadata != "object" || metadata == null) {
    return false;
  }

  // biome-ignore lint/plugin: only a real true hides a message, not "1" or 1
  return Reflect.get(metadata, "is_visually_hidden_from_conversation") === true;
}

// Reads whether ChatGPT is still working on the answer from its newest message.
// end_turn is ChatGPT's own word on it; older chats and stopped replies leave it
// out, so then the kind of message decides.
function isAnswerStillComing(newestMessage: object): boolean {
  const messageStatus = pickStringField(Reflect.get(newestMessage, "status"));
  const isBeingWritten = messageStatus == "in_progress";

  if (isBeingWritten) {
    return true;
  }

  const endTurn: unknown = Reflect.get(newestMessage, "end_turn");
  // biome-ignore lint/plugin: only a real boolean counts, not "true" or 1
  const hasEndedTurn = endTurn === true;

  if (hasEndedTurn) {
    return false;
  }

  // biome-ignore lint/plugin: only a real boolean counts, not "" or 0
  const hasPromisedMore = endTurn === false;

  if (hasPromisedMore) {
    return true;
  }

  return isStepBeforeAnswer(newestMessage);
}

// Tool calls, tool output, thinking, and commentary always come before the
// words ChatGPT shows, so an answer that ends on one of them is not over.
function isStepBeforeAnswer(message: object): boolean {
  const isToolOutput = pickRole(message) == "tool";
  const recipient = pickStringField(Reflect.get(message, "recipient"));
  const isSentToTool = recipient != null && recipient != "all";
  const isCommentary =
    pickStringField(Reflect.get(message, "channel")) == "commentary";
  const wordingKind = pickWordingKind(message);
  const isThinking =
    wordingKind == "thoughts" || wordingKind == "reasoning_recap";

  return isToolOutput || isSentToTool || isCommentary || isThinking;
}

// The words a message adds to the answer the page shows. A hidden message,
// a prompt, a tool message, and thinking add none.
function pickShownAnswerWords(message: object): string {
  const isShownWords =
    pickRole(message) == "assistant" &&
    isHiddenMessage(message) == false &&
    isShownAnswerPart(message);

  if (isShownWords == false) {
    return "";
  }

  return pickMessageWording(message);
}

// The answer is what ChatGPT says to the person. Messages sent to a tool,
// commentary between tool calls, and thinking are not part of it.
function isShownAnswerPart(message: object): boolean {
  const recipient = pickStringField(Reflect.get(message, "recipient"));
  const isSentToPerson = recipient == null || recipient == "all";
  const channel = pickStringField(Reflect.get(message, "channel"));
  const isCommentary = channel == "commentary";

  return isSentToPerson && isCommentary == false;
}

function pickWordingKind(message: object): string | undefined {
  const messageWording: unknown = Reflect.get(message, "content");

  if (typeof messageWording != "object" || messageWording == null) {
    return undefined;
  }

  return pickStringField(Reflect.get(messageWording, "content_type"));
}

function pickMessageWording(message: object): string {
  const messageWording: unknown = Reflect.get(message, "content");

  if (typeof messageWording != "object" || messageWording == null) {
    return "";
  }

  const wordingKind = pickWordingKind(message);
  const isWrittenWording =
    wordingKind == "text" || wordingKind == "multimodal_text";

  if (isWrittenWording == false) {
    return "";
  }

  const parts: unknown = Reflect.get(messageWording, "parts");

  if (Array.isArray(parts) == false) {
    return "";
  }

  const writtenParts: string[] = [];

  for (const part of parts) {
    if (typeof part != "string") {
      continue;
    }

    const isPartBlank = part.trim().length == 0;

    if (isPartBlank) {
      continue;
    }

    writtenParts.push(part);
  }

  return writtenParts.join("\n\n");
}

// Where the newest answer of the open chat stands in ChatGPT's saved copy.
// over: the saved answer is finished. coming: the chat is not saved yet, or
// its answer is still on its way. unknown: the saved copy could not be read,
// so the page alone decides.
export type SavedAnswerProgress = "over" | "coming" | "unknown";

// The page can pause for over a second in the middle of an answer, so a quiet
// page alone does not prove the answer is over. The saved copy says so.
export async function getSavedAnswerProgress(
  page: ChromeTab,
): Promise<SavedAnswerProgress> {
  // The id is read from the path alone, so "?q=/c/<id>" names no chat.
  const conversationId = pickConversationIdFromUrl(
    new URL(page.url()).pathname,
  );

  // A page with no chat in its address has no saved copy to ask.
  if (conversationId == null) {
    return "unknown";
  }

  const isNotSavedYet = conversationId.startsWith(unsavedConversationPrefix);

  if (isNotSavedYet) {
    return "coming";
  }

  let attempt: ChatGptAttempt;

  try {
    attempt = await tryGetChatGpt(page, getConversationApiPath(conversationId));
  } catch (error: unknown) {
    // The tab moved on while the call ran, so the page is not quiet after all.
    if (isNavigationError(error)) {
      return "coming";
    }

    throw error;
  }

  switch (attempt.kind) {
    case "answered":
      return pickSavedAnswerProgress(attempt.http);
    case "session-failed":
    case "signed-out":
    case "unreachable":
      return "unknown";
  }
}

function pickSavedAnswerProgress(
  conversationHttp: ChatGptHttp,
): SavedAnswerProgress {
  // ChatGPT saves a new chat a moment after it starts the answer.
  const isNotSavedYet = conversationHttp.status == 404;

  if (isNotSavedYet) {
    return "coming";
  }

  const isSuccess =
    conversationHttp.status >= 200 && conversationHttp.status < 300;

  if (isSuccess == false) {
    return "unknown";
  }

  let newestReply: NewestReply;

  try {
    const conversationFields = parseMessageFields(
      conversationHttp.bodyText,
      "ChatGPT chat",
    );

    newestReply = pickNewestReply(conversationFields);
  } catch {
    // A saved copy in a shape this code does not know leaves the page to decide.
    return "unknown";
  }

  switch (newestReply.kind) {
    case "done":
      return "over";
    case "waiting":
    case "no-prompt":
      return "coming";
  }
}
