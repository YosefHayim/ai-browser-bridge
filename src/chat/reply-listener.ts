// Hears each newer ChatGPT reply while the bridge is still waiting.
// A caller extends this class and replaces receive.

export class ReplyListener {
  async receive(replyText: string): Promise<void> {
    void replyText;
  }
}
