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

// What one call reached: ChatGPT's own reply, or the step that stopped first.
// It lets a caller that polls tell a short outage from a signed-out page.
export type ChatGptAttempt =
  | { kind: "answered"; http: ChatGptHttp }
  | { kind: "session-failed"; sessionStatus: number }
  | { kind: "signed-out" }
  | { kind: "unreachable"; reason: string };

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

export function tryGetChatGpt(
  page: ChromeTab,
  apiPath: string,
): Promise<ChatGptAttempt> {
  return page.evaluate(sendChatGptAttempt, { method: "GET", apiPath });
}

async function sendChatGpt(
  page: ChromeTab,
  call: ChatGptCall,
): Promise<ChatGptHttp> {
  const attempt = await page.evaluate(sendChatGptAttempt, call);

  switch (attempt.kind) {
    case "answered":
      return attempt.http;
    case "session-failed":
      throw new Error(
        `ChatGPT session request failed with HTTP ${attempt.sessionStatus}`,
      );
    case "signed-out":
      throw new Error(
        "ChatGPT session has no access token. Sign in to chatgpt.com in this Chrome.",
      );
    case "unreachable":
      throw new Error(`ChatGPT could not be reached: ${attempt.reason}`);
  }
}

export function pickHttpKind(
  httpStatus: number,
): "ok" | "rate-limited" | "failed" {
  if (httpStatus == 429) {
    return "rate-limited";
  }

  const isSuccess = httpStatus >= 200 && httpStatus < 300;

  if (isSuccess) {
    return "ok";
  }

  return "failed";
}

// Runs inside the page, so it holds no nested functions and returns every
// failure as a kind instead of throwing it across to Node.
async function sendChatGptAttempt(call: ChatGptCall): Promise<ChatGptAttempt> {
  try {
    const sessionReply = await fetch("/api/auth/session", {
      signal: AbortSignal.timeout(20_000),
    });

    if (sessionReply.ok == false) {
      return { kind: "session-failed", sessionStatus: sessionReply.status };
    }

    const session: unknown = await sessionReply.json();
    let accessToken = "";

    if (
      typeof session == "object" &&
      session != null &&
      "accessToken" in session
    ) {
      const candidate = Reflect.get(session, "accessToken");

      if (typeof candidate == "string") {
        accessToken = candidate;
      }
    }

    const isAccessTokenBlank = accessToken.length == 0;

    if (isAccessTokenBlank) {
      return { kind: "signed-out" };
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };
    const hasCallMessage = call.bodyText != null;
    let callMessage: string | undefined;

    if (hasCallMessage) {
      headers["Content-Type"] = "application/json";
      callMessage = call.bodyText;
    }

    const init: RequestInit = {
      method: call.method,
      headers,
      signal: AbortSignal.timeout(20_000),
    };

    if (callMessage != null) {
      init.body = callMessage;
    }

    const apiReply = await fetch(call.apiPath, init);
    const apiMessage = await apiReply.text();

    return {
      kind: "answered",
      http: { status: apiReply.status, bodyText: apiMessage },
    };
  } catch (error: unknown) {
    let reason = String(error);

    if (error instanceof Error) {
      reason = error.message;
    }

    return { kind: "unreachable", reason };
  }
}
