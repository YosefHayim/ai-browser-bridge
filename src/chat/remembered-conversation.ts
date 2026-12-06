// Remembers which ChatGPT conversation the next prompt should continue.
// A requested id switches to that conversation, and starting fresh clears it.

export interface RememberedConversation {
  conversationId?: string;
}

export function pickRememberedConversation(
  active: RememberedConversation,
  requestedId: string | undefined,
  startNew: boolean,
): string | undefined {
  if (startNew) {
    delete active.conversationId;
    return undefined;
  }

  const hasRequestedId = requestedId != null && requestedId.length > 0;

  if (hasRequestedId) {
    active.conversationId = requestedId;
    return requestedId;
  }

  return active.conversationId;
}

export function rememberConversation(
  active: RememberedConversation,
  conversationUrl: string,
): void {
  const conversationId = pickConversationIdFromUrl(conversationUrl);

  if (conversationId == null) return;

  active.conversationId = conversationId;
}

// The conversation id after /c/, stopping at the next slash, question mark, or hash.
// "https://chatgpt.com/c/kept?model=gpt" gives "kept".
export function pickConversationIdFromUrl(
  conversationUrl: string,
): string | undefined {
  const marker = "/c/";
  const markerIndex = conversationUrl.indexOf(marker);

  if (markerIndex < 0) return undefined;

  const start = markerIndex + marker.length;
  let end = start;

  while (end < conversationUrl.length) {
    const character = conversationUrl[end];

    if (character == "/" || character == "?" || character == "#") break;

    end += 1;
  }

  if (end == start) return undefined;

  return decodeURIComponent(conversationUrl.slice(start, end));
}
