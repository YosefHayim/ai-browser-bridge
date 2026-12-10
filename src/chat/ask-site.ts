// Sends one prompt to a site other than ChatGPT and returns the reply.
// It types only the new instruction, then waits for the reply on the page.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { prepareArenaComposer } from "@/providers/arena/arena-composer-tools.ts";
import { findConversationId } from "@/providers/chatgpt/chatgpt-conversations.ts";
import { pickDuckConversationId } from "@/providers/duck/duck-conversations.ts";
import { pickPathSegment } from "@/providers/shared-page/conversation-url.ts";
import {
  countLargeImages,
  defaultImageReplyTimeoutMilliseconds,
  waitForImageReply,
} from "@/providers/shared-page/large-image.ts";
import type { ChatSite, SiteId } from "@/providers/sites/chat-site.ts";
import { refuseSiteTool } from "@/providers/sites/site-capabilities.ts";
import type { AskTarget, ChatAsk, ChatReply } from "./ask-chatgpt.ts";
import { chooseSiteTools } from "./choose-site-tools.ts";
import { refuseRepeatedPrompt } from "./repeated-prompt.ts";
import { requirePromptOnPage } from "./shown-prompt.ts";

export interface SiteAskSetup {
  browser: AttachedChrome;
  provider: ChatSite;
}

export async function askSite(
  askServices: SiteAskSetup,
  askRequest: ChatAsk,
  target?: AskTarget,
): Promise<ChatReply> {
  if (askServices.provider.id == "chatgpt") {
    throw new Error(
      "Use chatgpt, claude, gemini, grok, perplexity, deepseek, duck, or arena.",
    );
  }

  const label = askServices.provider.label;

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

  const hasOpenConversation = conversationId != null;

  if (hasOpenConversation) {
    const openTurns = await askServices.provider.getThread(page);

    refuseRepeatedPrompt(askRequest.prompt, openTurns);
  }

  const modeName = target?.mode;

  if (modeName != null && modeName.length > 0) {
    const openMode = askServices.provider.openMode;

    if (openMode == null) {
      throw new Error(`${label} ask does not take --mode.`);
    }

    await openMode.call(askServices.provider, page, modeName);
  }

  const requestedModel = target?.model;

  if (requestedModel != null && requestedModel.length > 0) {
    const chooseModel = askServices.provider.chooseModel;

    if (chooseModel == null) {
      throw new Error(`${label} ask does not take --model.`);
    }

    await chooseModel.call(askServices.provider, page, requestedModel);
  }

  const requestedReasoning = target?.reasoning;

  if (requestedReasoning != null && requestedReasoning.length > 0) {
    const chooseReasoning = askServices.provider.chooseReasoning;

    if (chooseReasoning == null) {
      throw new Error(`${label} ask does not take --reasoning.`);
    }

    await chooseReasoning.call(askServices.provider, page, requestedReasoning);
  }

  if (askServices.provider.id == "arena") {
    await prepareArenaComposer(page, target?.tools);
  }

  await chooseSiteTools(askServices.provider.id, page, target?.tools);

  // Stop the reply already on the open page. --stop does not send a prompt by itself.
  if (target?.stop == true) {
    const stopReply = askServices.provider.stopReply;

    if (stopReply == null) {
      throw new Error(`${label} ask does not take --stop.`);
    }

    await stopReply.call(askServices.provider, page);
  }

  const previousReplies = await askServices.provider.getReplies(page);
  let imagesBefore = 0;

  if (target?.tools?.image) imagesBefore = await countLargeImages(page);

  await askServices.provider.sendPrompt(page, askRequest.prompt);

  var timeoutMs = 300_000;

  if (target?.tools?.image) timeoutMs = defaultImageReplyTimeoutMilliseconds;
  if (askRequest.timeoutMs != null) timeoutMs = askRequest.timeoutMs;

  let reply = "";

  if (target?.tools?.image) {
    reply = await waitForImageReply(
      page,
      askServices.provider,
      previousReplies,
      imagesBefore,
      timeoutMs,
    );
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

  return {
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

  const requestedModel = target.model;
  const hasModel = requestedModel != null && requestedModel.length > 0;

  refuseSiteTool(label, id, "model", hasModel);

  const reasoningLevel = target.reasoning;
  const hasReasoning = reasoningLevel != null && reasoningLevel.length > 0;

  refuseSiteTool(label, id, "reasoning", hasReasoning);
  refuseSiteTool(label, id, "stop", target.stop == true);

  const modeName = target.mode;
  const hasMode = modeName != null && modeName.length > 0;

  refuseSiteTool(label, id, "mode", hasMode);

  if (target.tools == null) return;

  const filePaths = target.tools.filePaths;
  const hasFile = filePaths != null && filePaths.length > 0;

  refuseSiteTool(label, id, "file", hasFile);
  refuseSiteTool(label, id, "search", target.tools.search);
  refuseSiteTool(label, id, "image", target.tools.image);
  refuseSiteTool(label, id, "research", target.tools.research);
}

function pickSiteConversationId(
  id: SiteId,
  pageAddress: string | undefined,
): string | undefined {
  const isAddressBlank = pageAddress == null || pageAddress.length == 0;

  if (isAddressBlank) return undefined;

  const conversationId = findSiteConversationId(id, pageAddress);

  if (conversationId != null) return conversationId;

  // Duck.ai keeps the chat on this device. The home address has no id.
  if (id == "duck") return undefined;

  return pageAddress;
}

// The chat id in a site's page address, or nothing when the address names no
// chat yet, such as the site's home page.
export function findSiteConversationId(
  id: SiteId,
  pageAddress: string,
): string | undefined {
  if (id == "duck") return pickDuckConversationId(pageAddress);

  // A new Perplexity chat uses /session/. Older chats still use /search/.
  if (id == "perplexity") {
    const fromSession = pickPathSegment(pageAddress, "/session/");

    if (fromSession != null) return fromSession;
  }

  const marker = getConversationMarker(id);

  if (marker == null) return undefined;

  return pickPathSegment(pageAddress, marker);
}

function getConversationMarker(id: SiteId): string | undefined {
  if (id == "claude") return "/chat/";
  if (id == "gemini") return "/app/";
  if (id == "grok") return "/c/";
  if (id == "perplexity") return "/search/";
  if (id == "deepseek") return "/a/chat/s/";
  if (id == "arena") return "/c/";

  return undefined;
}
