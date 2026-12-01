// Sends the growing ChatGPT reply to an MCP client as progress.
// Each notice carries the full reply so far, and the counter only goes up.

import { ReplyListener } from "@/chat/reply-listener.ts";

export interface ReplyProgressNotice {
  method: "notifications/progress";
  params: {
    progressToken: string | number;
    progress: number;
    message: string;
  };
}

export interface ProgressNoticeSender {
  notify(notice: ReplyProgressNotice): Promise<void>;
}

export class McpReplyProgress extends ReplyListener {
  private progress = 0;
  private readonly progressToken: string | number;
  private readonly sender: ProgressNoticeSender;

  constructor(progressToken: string | number, sender: ProgressNoticeSender) {
    super();
    this.progressToken = progressToken;
    this.sender = sender;
  }

  override async receive(replyText: string): Promise<void> {
    const isEmpty = replyText.length == 0;
    if (isEmpty) return;

    this.progress += 1;
    await this.sender.notify({
      method: "notifications/progress",
      params: {
        progressToken: this.progressToken,
        progress: this.progress,
        message: replyText,
      },
    });
  }
}
