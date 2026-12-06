// Turns a growing ChatGPT reply into the next piece of text to show.
// The terminal printer uses the new part, and progress reads the token from the request.

export function getReplyDelta(shownReply: string, reply: string): string {
  const isExtension = reply.startsWith(shownReply);

  if (isExtension) return reply.slice(shownReply.length);

  return reply;
}

export function pickProgressToken(meta: unknown): string | number | undefined {
  if (typeof meta != "object" || meta == null) return undefined;
  if ("progressToken" in meta == false) return undefined;

  const progressToken = meta.progressToken;

  if (typeof progressToken == "string") return progressToken;
  if (typeof progressToken == "number") return progressToken;

  return undefined;
}
