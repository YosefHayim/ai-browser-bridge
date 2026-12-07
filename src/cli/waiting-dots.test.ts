import { afterEach, describe, expect, test, vi } from "vitest";
import { TerminalReplyPrinter } from "./commands/terminal-reply.ts";
import { WaitingDots } from "./waiting-dots.ts";

class TerminalCapture {
  isTTY = true;
  readonly chunks: string[] = [];

  write(chunk: string): boolean {
    this.chunks.push(chunk);
    return true;
  }
}

describe("WaitingDots", () => {
  afterEach(function restoreTimers() {
    vi.useRealTimers();
  });

  test("lights a 3 by 3 grid until the reply arrives", async () => {
    vi.useFakeTimers();
    const terminalCapture = new TerminalCapture();
    const dots = new WaitingDots(
      terminalCapture as unknown as NodeJS.WriteStream,
    );
    const printer = new TerminalReplyPrinter(
      dots,
      terminalCapture as unknown as NodeJS.WriteStream,
    );

    dots.start();

    expect(terminalCapture.chunks.join("")).toContain("● ● ●\n· · ·\n· · ·");

    await vi.advanceTimersByTimeAsync(80);

    expect(terminalCapture.chunks.join("")).toContain("· ● ●\n· · ●\n· · ·");

    await printer.receive("Hello");

    const written = terminalCapture.chunks.join("");
    const lengthWhenReplyArrives = terminalCapture.chunks.length;

    expect(written.endsWith("\nHello")).toBe(true);

    await vi.advanceTimersByTimeAsync(400);

    expect(terminalCapture.chunks.length).toBe(lengthWhenReplyArrives);
  });

  test("stays quiet when the output is not a terminal", () => {
    const terminalCapture = new TerminalCapture();

    terminalCapture.isTTY = false;

    const dots = new WaitingDots(
      terminalCapture as unknown as NodeJS.WriteStream,
    );

    dots.start();

    expect(terminalCapture.chunks).toEqual([]);
  });
});
