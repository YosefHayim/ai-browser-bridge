// Calls ChatGPT from inside the signed-in page.
// The access token stays in the page and is never returned or logged.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export interface ChatGptCall {
  method: "GET" | "PATCH";
  apiPath: string;
  bodyText?: string;
}

export interface ChatGptHttp {
  status: number;
  bodyText: string;
}

export function getChatGpt(
  page: ChromeTab,
  apiPath: string,
): Promise<ChatGptHttp> {
  return sendChatGpt(page, { method: "GET", apiPath });
}

export function patchChatGpt(
  page: ChromeTab,
  apiPath: string,
  serializedPatch: string,
): Promise<ChatGptHttp> {
  return sendChatGpt(page, {
    method: "PATCH",
    apiPath,
    bodyText: serializedPatch,
  });
}

function sendChatGpt(page: ChromeTab, call: ChatGptCall): Promise<ChatGptHttp> {
  return page.evaluate(sendChatGptHttp, call);
}

export function pickHttpKind(
  httpStatus: number,
): "ok" | "rate-limited" | "failed" {
  if (httpStatus == 429) return "rate-limited";

  const isSuccess = httpStatus >= 200 && httpStatus < 300;

  if (isSuccess) return "ok";

  return "failed";
}

async function sendChatGptHttp(call: ChatGptCall): Promise<ChatGptHttp> {
  const sessionReply = await fetch("/api/auth/session", {
    signal: AbortSignal.timeout(20_000),
  });

  if (sessionReply.ok == false) {
    throw new Error(
      `ChatGPT session request failed with HTTP ${sessionReply.status}`,
    );
  }

  const session: unknown = await sessionReply.json();
  var accessToken = "";

  if (
    typeof session == "object" &&
    session != null &&
    "accessToken" in session
  ) {
    const candidate = Reflect.get(session, "accessToken");

    if (typeof candidate == "string") accessToken = candidate;
  }

  const isAccessTokenBlank = accessToken.length == 0;

  if (isAccessTokenBlank) {
    throw new Error(
      "ChatGPT session has no access token. Sign in to chatgpt.com in this Chrome.",
    );
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  const hasCallMessage = call.bodyText != null;
  var callMessage: string | undefined;

  if (hasCallMessage) {
    headers["Content-Type"] = "application/json";
    callMessage = call.bodyText;
  }

  const init: RequestInit = {
    method: call.method,
    headers,
    signal: AbortSignal.timeout(20_000),
  };

  if (callMessage != null) init.body = callMessage;

  const apiReply = await fetch(call.apiPath, init);
  const apiMessage = await apiReply.text();

  return { status: apiReply.status, bodyText: apiMessage };
}
