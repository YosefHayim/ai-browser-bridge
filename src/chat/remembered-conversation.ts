// Remembers which ChatGPT conversation the next prompt should continue.
// It keeps the id from the conversation URL the last reply came from.

export interface RememberedConversation {
  conversationId?: string;
}

export function rememberConversation(
  active: RememberedConversation,
  conversationUrl: string,
): void {
  const conversationId = parseConversationIdFromUrl(conversationUrl);

  if (conversationId == null) {
    return;
  }

  active.conversationId = conversationId;
}

// The conversation id after /c/, stopping at the next slash, question mark, or hash.
// "https://chatgpt.com/c/kept?model=gpt" gives "kept".
export function parseConversationIdFromUrl(
  conversationUrl: string,
): string | undefined {
  const marker = "/c/";
  const markerIndex = conversationUrl.indexOf(marker);

  if (markerIndex < 0) {
    return undefined;
  }

  const start = markerIndex + marker.length;
  let end = start;

  while (end < conversationUrl.length) {
    const character = conversationUrl[end];

    if (character == "/" || character == "?" || character == "#") {
      break;
    }

    end += 1;
  }

  if (end == start) {
    return undefined;
  }

  // A tab address with a broken % escape names no conversation, so one odd tab
  // cannot stop a search across all open tabs.
  try {
    return decodeURIComponent(conversationUrl.slice(start, end));
  } catch (error) {
    if (error instanceof URIError) {
      return undefined;
    }

    throw error;
  }
}
