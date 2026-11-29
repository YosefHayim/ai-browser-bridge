import type { ChromeProfileController } from "@/browser/browser-controller.ts";
import type { ChatWebProvider } from "@/providers/types.ts";
import { appendSessionEvent, createSessionId } from "@/sessions.ts";

export interface AskChatAgentRequest {
  prompt: string;
  conversationId?: string;
  timeoutMs?: number;
}

export interface AskChatAgentServices {
  browser: ChromeProfileController;
  provider: ChatWebProvider;
  repoRoot: string;
}

export interface AskChatAgentReply {
  sessionId: string;
  provider: "chatgpt";
  reply: string;
  conversationUrl: string;
}

export async function askWebAgent(
  askServices: AskChatAgentServices,
  askRequest: AskChatAgentRequest,
): Promise<AskChatAgentReply> {
  const defaultReplyTimeoutMilliseconds = 300_000;
  const page = await askServices.browser.findOrOpenPage(askServices.provider.homeUrl);
  await askServices.provider.openConversation(page, readConversationId(askRequest.conversationId));

  const previousReplyCount = (await askServices.provider.readReplies(page)).length;
  await askServices.provider.sendPrompt(page, askRequest.prompt);

  const reply = await askServices.provider.waitForReply(
    page,
    previousReplyCount,
    askRequest.timeoutMs ?? defaultReplyTimeoutMilliseconds,
  );
  const conversationUrl = page.url();
  const sessionId = createSessionId();

  await appendSessionEvent(askServices.repoRoot, sessionId, {
    type: "ask",
    provider: "chatgpt",
    createdAt: new Date().toISOString(),
    details: {
      prompt: askRequest.prompt,
      reply,
      conversationUrl,
    },
  });

  return {
    sessionId,
    provider: "chatgpt",
    reply,
    conversationUrl,
  };
}

function readConversationId(candidate: string | undefined): string | undefined {
  if (candidate == null) return undefined;

  // Capture group 1 is the ID between /c/ and the next "/", "?" or "#" in a ChatGPT URL.
  const conversationRoute = /\/c\/([^/?#]+)/.exec(candidate);
  const isConversationUrl = conversationRoute != null;
  if (isConversationUrl == false) return candidate;

  return decodeURIComponent(conversationRoute[1]);
}
