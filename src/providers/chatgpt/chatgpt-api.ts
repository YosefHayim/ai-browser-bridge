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
  bodyText: string,
): Promise<ChatGptHttp> {
  return sendChatGpt(page, { method: "PATCH", apiPath, bodyText });
}

function sendChatGpt(page: ChromeTab, call: ChatGptCall): Promise<ChatGptHttp> {
  return page.evaluate(sendChatGptHttp, call);
}

export function readHttpKind(status: number): "ok" | "rate-limited" | "failed" {
  if (status == 429) return "rate-limited";

  const isSuccess = status >= 200 && status < 300;

  if (isSuccess) return "ok";

  return "failed";
}

async function sendChatGptHttp(call: ChatGptCall): Promise<ChatGptHttp> {
  const sessionReply = await fetch("/api/auth/session");

  if (sessionReply.ok == false) {
    throw new Error(
      `ChatGPT session request failed with HTTP ${sessionReply.status}`,
    );
  }

  const session: unknown = await sessionReply.json();
  var token = "";

  if (
    typeof session == "object" &&
    session != null &&
    "accessToken" in session
  ) {
    const candidate = Reflect.get(session, "accessToken");

    if (typeof candidate == "string") token = candidate;
  }

  if (token.length == 0) {
    throw new Error(
      "ChatGPT session has no access token. Sign in to chatgpt.com in this Chrome.",
    );
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  const hasBody = call.bodyText != null;
  var body: string | undefined;

  if (hasBody) {
    headers["Content-Type"] = "application/json";
    body = call.bodyText;
  }

  const init: RequestInit = { method: call.method, headers };

  if (body != null) init.body = body;

  const apiReply = await fetch(call.apiPath, init);
  const bodyText = await apiReply.text();

  return { status: apiReply.status, bodyText };
}
