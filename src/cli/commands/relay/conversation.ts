// The relay talk itself: asking each side in its own chat, passing each reply
// to the other side, and ending on agreement, the round limit, or a failure.

import { askBackgroundChrome } from "@/background-chrome/send-call.ts";
import type { AskTarget, ChatReply } from "@/chat/ask-chatgpt.ts";
import { findSiteConversationId } from "@/chat/ask-site.ts";
import { parseConversationIdFromUrl } from "@/chat/remembered-conversation.ts";
import type { ResolvedSettings } from "@/cli/settings.ts";
import { getErrorReason } from "@/common/error-reason.ts";
import type { SiteId } from "@/providers/sites/chat-site.ts";
import { createAskRequest } from "../ask/request.ts";
import type { RelayPlan, RelaySide } from "./plan.ts";
import {
  createAnsweringPrompt,
  createOpeningPrompt,
  isAgreementReply,
} from "./prompts.ts";

// One message bridge types into a site. No chat id means a new chat.
export interface SideAsk {
  site: SiteId;
  prompt: string;
  conversationId: string | null;
  target: AskTarget;
}

export interface RelayMessage {
  round: number;
  label: string;
  reply: string;
}

type RelayStopReason = "agreed" | "round-limit" | "failed" | "save-failed";

interface RelayChatLink {
  provider: SiteId;
  conversationUrl: string | null;
}

export interface RelayEnding {
  stopReason: RelayStopReason;
  rounds: number;
  chats: RelayChatLink[];
  error?: string;
}

// The chat one side is talking in. The id is known after its first reply.
interface RelayChat {
  side: RelaySide;
  conversationId: string | null;
  conversationUrl: string | null;
}

// Where the talk stands. The round, the asking chat and whether a reply was
// being saved name a failure.
interface RelayTalk {
  plan: RelayPlan;
  openerChat: RelayChat;
  answererChat: RelayChat;
  round: number;
  askingChat: RelayChat;
  isSavingReply: boolean;
  askRelaySide: (sideAsk: SideAsk) => Promise<ChatReply>;
  saveRelayMessage: (message: RelayMessage) => Promise<void>;
}

export function createRelaySideAsker(
  settings: ResolvedSettings,
  timeoutMs: number | undefined,
): (sideAsk: SideAsk) => Promise<ChatReply> {
  return async function askRelaySide(sideAsk: SideAsk): Promise<ChatReply> {
    const isNewChat = sideAsk.conversationId == null;
    const chromeAnswer = await askBackgroundChrome(
      createAskRequest(
        settings,
        sideAsk.prompt,
        timeoutMs,
        sideAsk.conversationId ?? undefined,
        sideAsk.target,
        isNewChat,
      ),
      undefined,
      sideAsk.site,
    );

    return chromeAnswer.reply;
  };
}

// The opener starts a new chat with the topic and the rules. The answerer
// starts its own chat with the same, plus the opener's first reply as the
// person's view. After that, each reply goes to the other side as it is.
export async function relayConversation(
  plan: RelayPlan,
  askRelaySide: (sideAsk: SideAsk) => Promise<ChatReply>,
  saveRelayMessage: (message: RelayMessage) => Promise<void>,
): Promise<RelayEnding> {
  const openerChat: RelayChat = {
    side: plan.opener,
    conversationId: null,
    conversationUrl: null,
  };
  const answererChat: RelayChat = {
    side: plan.answerer,
    conversationId: null,
    conversationUrl: null,
  };
  const talk: RelayTalk = {
    plan,
    openerChat,
    answererChat,
    round: 1,
    askingChat: openerChat,
    isSavingReply: false,
    askRelaySide,
    saveRelayMessage,
  };

  try {
    const answererView = await exchangeOpeningReplies(talk);
    const stopReason = await exchangeLaterReplies(talk, answererView);

    return createEnding(talk, stopReason);
  } catch (error: unknown) {
    if (talk.isSavingReply) {
      const unsavedEnding = createEnding(talk, "save-failed");

      unsavedEnding.error = getErrorReason(error);

      return unsavedEnding;
    }

    const ending = createEnding(talk, "failed");

    ending.error = `${talk.askingChat.side.label} failed in round ${talk.round}: ${getErrorReason(error)}`;

    return ending;
  }
}

function createEnding(
  talk: RelayTalk,
  stopReason: RelayStopReason,
): RelayEnding {
  return {
    stopReason,
    rounds: talk.round,
    chats: [createChatLink(talk.openerChat), createChatLink(talk.answererChat)],
  };
}

// Round 1. Returns the answerer's reply, which goes to the opener next.
async function exchangeOpeningReplies(talk: RelayTalk): Promise<string> {
  const openerView = await askInChat(
    talk.openerChat,
    createOpeningPrompt(talk.plan.topic),
    talk.askRelaySide,
  );

  await saveReply(talk, openerView);

  talk.askingChat = talk.answererChat;

  const answererView = await askInChat(
    talk.answererChat,
    createAnsweringPrompt(talk.plan.topic, openerView),
    talk.askRelaySide,
  );

  await saveReply(talk, answererView);

  return answererView;
}

async function saveReply(talk: RelayTalk, reply: string): Promise<void> {
  talk.isSavingReply = true;

  await talk.saveRelayMessage({
    round: talk.round,
    label: talk.askingChat.side.label,
    reply,
  });

  talk.isSavingReply = false;
}

// Round 2 and on, until both sides agree or the round limit is reached.
async function exchangeLaterReplies(
  talk: RelayTalk,
  answererView: string,
): Promise<"agreed" | "round-limit"> {
  let latestReply = answererView;
  // The opening replies answer the rules, so AGREED counts from round 2 on.
  let hasEarlierSideAgreed = false;

  while (talk.round < talk.plan.roundLimit) {
    talk.round += 1;

    for (const chat of [talk.openerChat, talk.answererChat]) {
      talk.askingChat = chat;
      latestReply = await askInChat(chat, latestReply, talk.askRelaySide);

      await saveReply(talk, latestReply);

      const hasSideAgreed = isAgreementReply(latestReply);
      const haveBothAgreed = hasSideAgreed && hasEarlierSideAgreed;

      if (haveBothAgreed) {
        return "agreed";
      }

      hasEarlierSideAgreed = hasSideAgreed;
    }
  }

  return "round-limit";
}

// Sends one message in a side's own chat and checks the reply came from it.
// The model and reasoning go only with the first message: the chat keeps them.
async function askInChat(
  chat: RelayChat,
  prompt: string,
  askRelaySide: (sideAsk: SideAsk) => Promise<ChatReply>,
): Promise<string> {
  const isFirstAsk = chat.conversationId == null;
  let target: AskTarget = {};

  if (isFirstAsk) {
    target = chat.side.firstTarget;
  }

  const chatReply = await askRelaySide({
    site: chat.side.site,
    prompt,
    conversationId: chat.conversationId,
    target,
  });
  const reply = chatReply.reply.trim();
  const isReplyEmpty = reply.length == 0;

  if (isReplyEmpty) {
    throw new Error("the reply was empty.");
  }

  // Without the chat id, the next message could land in another chat.
  const conversationId = findRelayConversationId(
    chat.side.site,
    chatReply.conversationUrl,
  );

  if (conversationId == null) {
    throw new Error(
      `no chat id in ${chatReply.conversationUrl}, so the next message could go to another chat.`,
    );
  }

  const isOtherChat =
    isFirstAsk == false && conversationId != chat.conversationId;

  if (isOtherChat) {
    throw new Error(
      `the reply came from another chat (${chatReply.conversationUrl}).`,
    );
  }

  chat.conversationId = conversationId;
  chat.conversationUrl = chatReply.conversationUrl;

  return reply;
}

export function findRelayConversationId(
  site: SiteId,
  conversationUrl: string,
): string | undefined {
  if (site == "chatgpt") {
    return parseConversationIdFromUrl(conversationUrl);
  }

  return findSiteConversationId(site, conversationUrl);
}

function createChatLink(chat: RelayChat): RelayChatLink {
  return { provider: chat.side.site, conversationUrl: chat.conversationUrl };
}
