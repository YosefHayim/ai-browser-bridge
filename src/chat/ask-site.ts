// Sends one prompt to a site other than ChatGPT and records both sides.
// It types only the new instruction, writes that line, waits for the reply, then writes the reply.

import { randomUUID } from "node:crypto";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { appendExchange, type ExchangeLine } from "@/exchange-log.ts";
import { prepareArenaComposer } from "@/providers/arena/arena-composer-tools.ts";
import type { ChatSite, SiteId } from "@/providers/chat-site.ts";
import { findConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { pickPathSegment } from "@/providers/conversation-url.ts";
import { pickDuckConversationId } from "@/providers/duck/duck-conversations.ts";
import {
  countLargeImages,
  waitForNewLargeImage,
} from "@/providers/large-image.ts";
import { siteLabel } from "@/providers/open-site.ts";
import { refuseSiteTool } from "@/providers/site-capabilities.ts";
import type { AskTarget, ChatAsk, ChatReply } from "./ask-chatgpt.ts";
import { chooseSiteTools } from "./choose-site-tools.ts";
import { refuseRepeatedPrompt } from "./repeated-prompt.ts";

export interface SiteAskSetup {
  browser: AttachedChrome;
  provider: ChatSite;
  repoRoot: string;
}

export async function askSite(
  askServices: SiteAskSetup,
  askRequest: ChatAsk,
  localClient: string,
  target?: AskTarget,
): Promise<ChatReply> {
  if (askServices.provider.id == "chatgpt") {
    throw new Error(
      "Use chatgpt, claude, gemini, grok, perplexity, deepseek, duck, or arena.",
    );
  }

  const label = siteLabel(askServices.provider.id);

  refuseBrowserAskTarget(label, askServices.provider.id, target);

  const startNew = askRequest.startNew == true;
  const isNewChat = startNew;
  const homeUrl = askServices.provider.homeUrl;
  var page: ChromeTab;

  if (isNewChat) {
    page = await askServices.browser.openPage(homeUrl);
  } else {
    page = await askServices.browser.findOrOpenPage(homeUrl);
  }

  var conversationId = pickSiteConversationId(
    askServices.provider.id,
    askRequest.conversationId,
  );

  if (startNew == false && conversationId == null && target?.query != null) {
    const fromUrl = pickSiteConversationId(
      askServices.provider.id,
      target.query,
    );

    if (fromUrl != null) {
      conversationId = fromUrl;
    } else {
      const listed = await askServices.provider.listConversations(page);

      conversationId = findConversationId(listed, target.query);
    }
  }

  await askServices.provider.openConversation(page, conversationId, startNew);

  const signedIn = await askServices.provider.isSignedIn(page);

  if (signedIn == false) {
    throw new Error(
      `${label} is not signed in. Sign in once in the bridge Chrome.`,
    );
  }

  const pageConversationId = pickSiteConversationId(
    askServices.provider.id,
    page.url(),
  );

  if (pageConversationId != null) conversationId = pageConversationId;

  await refuseRepeatedPrompt(
    askServices.repoRoot,
    conversationId,
    askRequest.prompt,
  );

  if (askServices.provider.id == "arena") {
    await prepareArenaComposer(page, target?.model, target?.tools);
  }

  await chooseSiteTools(askServices.provider.id, page, target?.tools);

  const previousReplies = await askServices.provider.getReplies(page);
  var imagesBefore = 0;

  if (target?.tools?.image) imagesBefore = await countLargeImages(page);

  await askServices.provider.sendPrompt(page, askRequest.prompt);

  const turnId = randomUUID();
  var speaker = localClient.trim();

  const isSpeakerBlank = speaker.length == 0;

  if (isSpeakerBlank) speaker = "local";

  const promptExchange: ExchangeLine = {
    at: new Date().toISOString(),
    turnId,
    from: speaker,
    to: askServices.provider.id,
    text: askRequest.prompt,
  };

  if (conversationId != null) promptExchange.conversationId = conversationId;

  await appendExchange(askServices.repoRoot, promptExchange);

  var timeoutMs = 300_000;

  if (askRequest.timeoutMs != null) timeoutMs = askRequest.timeoutMs;

  var reply = "";

  if (target?.tools?.image) {
    await waitForNewLargeImage(page, imagesBefore, timeoutMs);
    reply = await getNewestReply(askServices.provider, page, previousReplies);
  } else {
    reply = await askServices.provider.waitForReply(
      page,
      previousReplies,
      timeoutMs,
      askRequest.listener,
    );
  }
  const conversationUrl = page.url();

  if (isNewChat)
    await requirePromptOnPage(askServices.provider, page, askRequest.prompt);

  var settledConversationId = pickSiteConversationId(
    askServices.provider.id,
    conversationUrl,
  );

  if (settledConversationId == null) settledConversationId = conversationId;

  const replyExchange: ExchangeLine = {
    at: new Date().toISOString(),
    turnId,
    from: askServices.provider.id,
    to: speaker,
    text: reply,
  };

  if (settledConversationId != null) {
    replyExchange.conversationId = settledConversationId;
  }

  await appendExchange(askServices.repoRoot, replyExchange);

  return {
    sessionId: turnId,
    provider: askServices.provider.id,
    reply,
    conversationUrl,
  };
}

export function refuseBrowserAskTarget(
  label: string,
  id: SiteId,
  target: AskTarget | undefined,
): void {
  if (target == null) return;

  if (target.model != null && id != "arena") {
    throw new Error(`${label} ask does not take --model.`);
  }

  if (target.reasoning != null) {
    throw new Error(`${label} ask does not take --reasoning.`);
  }

  if (target.tools == null) return;

  refuseSiteTool(label, id, "file", target.tools.filePath != null);
  refuseSiteTool(label, id, "search", target.tools.search);
  refuseSiteTool(label, id, "image", target.tools.image);
  refuseSiteTool(label, id, "research", target.tools.research);
}

async function getNewestReply(
  provider: ChatSite,
  page: ChromeTab,
  previousReplies: readonly string[],
): Promise<string> {
  const replies = await provider.getReplies(page);

  for (const reply of replies) {
    if (previousReplies.includes(reply)) continue;

    return reply;
  }

  return "image";
}

function pickSiteConversationId(
  id: SiteId,
  pageAddress: string | undefined,
): string | undefined {
  const isAddressBlank = pageAddress == null || pageAddress.length == 0;

  if (isAddressBlank) return undefined;

  // Duck.ai keeps the chat on this device. The home address has no id.
  if (id == "duck") return pickDuckConversationId(pageAddress);

  // A new Perplexity chat uses /session/. Older chats still use /search/.
  if (id == "perplexity") {
    const fromSession = pickPathSegment(pageAddress, "/session/");

    if (fromSession != null) return fromSession;
  }

  const marker = conversationMarker(id);

  if (marker == null) return pageAddress;

  const fromUrl = pickPathSegment(pageAddress, marker);

  if (fromUrl != null) return fromUrl;

  return pageAddress;
}

function conversationMarker(id: SiteId): string | undefined {
  if (id == "claude") return "/chat/";
  if (id == "gemini") return "/app/";
  if (id == "grok") return "/c/";
  if (id == "perplexity") return "/search/";
  if (id == "deepseek") return "/a/chat/s/";
  if (id == "arena") return "/c/";

  return undefined;
}

async function requirePromptOnPage(
  provider: ChatSite,
  page: ChromeTab,
  prompt: string,
): Promise<void> {
  const turns = await provider.getThread(page);

  for (const turn of turns) {
    if (turn.speaker != "You") continue;
    if (turn.text.includes(prompt) == false) continue;

    return;
  }

  throw new Error(
    "This reply is from another conversation. Nothing was accepted.",
  );
}
