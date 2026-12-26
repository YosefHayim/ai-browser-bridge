// Prints a ChatGPT reply in the terminal as it grows.
// Each receive clears the wait dots, then writes only the new characters.

import { getReplyDelta } from "@/chat/growing-reply.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";
import { removeTerminalControls } from "@/common/terminal-controls.ts";
import type { WaitingDots } from "../waiting-dots.ts";

export class TerminalReplyPrinter extends ReplyListener {
  private shownReply = "";
  private readonly terminalStream: NodeJS.WriteStream;
  private readonly waitingDots: WaitingDots | undefined;

  constructor(waitingDots?: WaitingDots, terminalStream?: NodeJS.WriteStream) {
    super();
    this.terminalStream = process.stdout;
    this.waitingDots = waitingDots;

    if (terminalStream != null) {
      this.terminalStream = terminalStream;
    }
  }

  override async receive(reply: string): Promise<void> {
    if (this.waitingDots != null) {
      this.waitingDots.stop();
    }

    const delta = getReplyDelta(this.shownReply, reply);
    const isReplacement = reply.startsWith(this.shownReply) == false;
    const isFirstReplyChunk = this.shownReply.length == 0;

    if (isFirstReplyChunk) {
      this.terminalStream.write("\n");
    }

    if (isReplacement && isFirstReplyChunk == false) {
      this.terminalStream.write("\n");
    }

    this.terminalStream.write(removeTerminalControls(delta));
    this.shownReply = reply;
  }
}
