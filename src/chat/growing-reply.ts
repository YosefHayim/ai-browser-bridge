// Turns a growing ChatGPT reply into the next piece of text to show.
// The terminal printer shows only the new part.

export function getReplyDelta(shownReply: string, reply: string): string {
  const isExtension = reply.startsWith(shownReply);

  if (isExtension) {
    return reply.slice(shownReply.length);
  }

  return reply;
}
