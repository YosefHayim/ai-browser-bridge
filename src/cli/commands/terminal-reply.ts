// Prints a ChatGPT reply in the terminal as it grows.
// Each receive clears the wait dots, then writes only the new characters.

import { readReplyDelta } from "@/chat/growing-reply.ts";
import { ReplyListener } from "@/chat/reply-listener.ts";
import type { WaitingDots } from "../waiting-dots.ts";

export class TerminalReplyPrinter extends ReplyListener {
  private shownReply = "";
  private readonly output: NodeJS.WriteStream;
  private readonly waitingDots: WaitingDots | undefined;

  constructor(waitingDots?: WaitingDots, output?: NodeJS.WriteStream) {
    super();
    this.output = process.stdout;
    this.waitingDots = waitingDots;

    if (output != null) this.output = output;
  }

  override async receive(replyText: string): Promise<void> {
    if (this.waitingDots != null) this.waitingDots.stop();

    const delta = readReplyDelta(this.shownReply, replyText);
    const isReplacement = replyText.startsWith(this.shownReply) == false;
    const isFirstText = this.shownReply.length == 0;

    if (isFirstText) this.output.write("\n");
    if (isReplacement && isFirstText == false) this.output.write("\n");

    this.output.write(delta);
    this.shownReply = replyText;
  }
}
