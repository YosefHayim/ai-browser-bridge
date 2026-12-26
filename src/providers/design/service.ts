// Calls Claude Design's own service from the signed-in tab and reads fields from its answers.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

export const DESIGN_LABEL = "Design";
export const DESIGN_HOME_URL = "https://claude.ai/design";
export const BASE64_ENCODING = "base64";

interface DesignServiceCall {
  methodName: string;
  callMessage: string;
  organizationUuid: string;
}

interface DesignServiceReply {
  status: number;
  serviceMessage: string;
}

export function getDesignOrganization(): string {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // document.cookie can see lastActiveOrg only when the page itself can read that cookie.
  const cookieHeader = document.cookie;
  const cookieParts = cookieHeader.split(";");
  let organizationUuid = "";
  let organizationCookie = "";

  for (const cookiePart of cookieParts) {
    const trimmedPart = cookiePart.trim();
    const separatorIndex = trimmedPart.indexOf("=");

    if (separatorIndex <= 0) {
      continue;
    }

    const cookieName = trimmedPart.slice(0, separatorIndex);

    if (cookieName != "lastActiveOrg") {
      continue;
    }

    organizationCookie = trimmedPart.slice(separatorIndex + 1);

    try {
      organizationUuid = decodeURIComponent(organizationCookie);
    } catch (error) {
      const isUriError = error instanceof URIError;

      if (isUriError == false) {
        throw error;
      }

      organizationUuid = organizationCookie;
    }
  }

  return organizationUuid;
}

async function postDesignService(
  call: DesignServiceCall,
): Promise<DesignServiceReply> {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const servicePath = `/design/anthropic.omelette.api.v1alpha.OmeletteService/${call.methodName}`;
  const reply = await fetch(servicePath, {
    method: "POST",
    credentials: "include",
    headers: {
      "content-type": "application/json",
      "connect-protocol-version": "1",
      "x-organization-uuid": call.organizationUuid,
    },
    body: call.callMessage,
  });
  const serviceMessage = await reply.text();

  return { status: reply.status, serviceMessage };
}

export function isClaudeHost(pageUrl: string): boolean {
  if (URL.canParse(pageUrl) == false) {
    return false;
  }

  return new URL(pageUrl).hostname == "claude.ai";
}

export function isPlainObject(
  candidate: unknown,
): candidate is Record<string, unknown> {
  return (
    typeof candidate == "object" &&
    candidate != null &&
    Array.isArray(candidate) == false
  );
}

export function pickStringField(field: unknown): string | null {
  if (typeof field != "string") {
    return null;
  }

  return field;
}

export function pickBooleanField(field: unknown): boolean | null {
  if (typeof field != "boolean") {
    return null;
  }

  return field;
}

function pickServiceFailure(
  methodName: string,
  status: number,
  serviceMessage: string,
): Error {
  if (status == 401 || status == 403) {
    return new Error(
      `${DESIGN_LABEL} ${methodName}: not signed in (${status}) — sign in at claude.ai in the bridge Chrome.`,
    );
  }

  let failureMessage = serviceMessage.slice(0, 200);

  try {
    const decoded: unknown = JSON.parse(serviceMessage);

    if (isPlainObject(decoded)) {
      const connectMessage = pickStringField(decoded["message"]);

      if (connectMessage != null && connectMessage.length > 0) {
        failureMessage = connectMessage;
      }
    }
  } catch (error) {
    const isSyntaxError = error instanceof SyntaxError;

    if (isSyntaxError == false) {
      throw error;
    }
  }

  return new Error(
    `${DESIGN_LABEL} ${methodName} failed (${status}): ${failureMessage}`,
  );
}

export async function postDesign(
  page: ChromeTab,
  methodName: string,
  callFields: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const pageUrl = page.url();

  if (isClaudeHost(pageUrl) == false) {
    await page.goto(DESIGN_HOME_URL);
  }

  const organizationUuid = await page.evaluate(getDesignOrganization);

  if (organizationUuid.length == 0) {
    throw new Error(
      `${DESIGN_LABEL}: no active organization — sign in at claude.ai in the bridge Chrome.`,
    );
  }

  const callMessage = JSON.stringify(callFields);
  const serviceReply = await page.evaluate(postDesignService, {
    methodName,
    callMessage,
    organizationUuid,
  });
  const isFailure = serviceReply.status < 200 || serviceReply.status >= 300;

  if (isFailure) {
    throw pickServiceFailure(
      methodName,
      serviceReply.status,
      serviceReply.serviceMessage,
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(serviceReply.serviceMessage);
  } catch (error) {
    const isSyntaxError = error instanceof SyntaxError;

    if (isSyntaxError == false) {
      throw error;
    }

    throw new Error(
      `${DESIGN_LABEL} ${methodName}: unexpected reply shape (not JSON).`,
    );
  }

  if (isPlainObject(parsed) == false) {
    throw new Error(
      `${DESIGN_LABEL} ${methodName}: unexpected reply shape (not an object).`,
    );
  }

  return parsed;
}
