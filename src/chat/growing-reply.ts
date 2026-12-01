// Turns a growing ChatGPT reply into the next piece of text to show.
// The terminal printer uses the new part, and progress reads the token from the request.

export function readReplyDelta(shownReply: string, replyText: string): string {
  const isExtension = replyText.startsWith(shownReply);

  if (isExtension) return replyText.slice(shownReply.length);

  return replyText;
}

export function readProgressToken(meta: unknown): string | number | undefined {
  if (typeof meta != "object" || meta == null) return undefined;
  if ("progressToken" in meta == false) return undefined;

  const progressToken = meta.progressToken;

  if (typeof progressToken == "string") return progressToken;
  if (typeof progressToken == "number") return progressToken;

  return undefined;
}
