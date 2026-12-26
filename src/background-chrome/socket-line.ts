// Reads one line from a background Chrome process socket, and sends the
// background process's answer back. Both sides of the background process use
// it: the background process reads requests, and a command reads the background
// process's proof. Kept apart from process.ts so tests can run it.

import type { Socket } from "node:net";

export interface SocketLineLimits {
  // What the line is, used in error messages, such as "request" or "proof".
  lineName: string;
  largestLineCharacters: number;
  lineWaitMilliseconds: number;
}

export function readSocketLine(
  socket: Socket,
  limits: SocketLineLimits,
): Promise<string> {
  let received = "";

  socket.setEncoding("utf8");
  socket.setTimeout(limits.lineWaitMilliseconds);

  return new Promise((resolve, reject) => {
    socket.on("data", receiveLineChunk);
    socket.once("end", reportClosed);
    socket.once("timeout", reportSilent);
    socket.once("error", reject);

    function receiveLineChunk(chunk: string): void {
      received += chunk;

      const newline = received.indexOf("\n");

      if (newline < 0) {
        const isLineTooLong = received.length > limits.largestLineCharacters;

        if (isLineTooLong) {
          stopReading();
          reject(
            new Error(
              `The background Chrome process ${limits.lineName} is too long.`,
            ),
          );
        }

        return;
      }

      stopReading();
      // Each side waits for the other's line before it writes the next one,
      // so nothing follows the newline in this chunk.
      resolve(received.slice(0, newline));
    }

    function stopReading(): void {
      socket.off("data", receiveLineChunk);
      socket.off("end", reportClosed);
      socket.off("timeout", reportSilent);
      // A held ask can run for many minutes after its request arrives.
      socket.setTimeout(0);
    }

    function reportClosed(): void {
      stopReading();
      reject(
        new Error(
          `The background Chrome process socket closed before the ${limits.lineName} arrived.`,
        ),
      );
    }

    function reportSilent(): void {
      stopReading();
      reject(
        new Error(
          `Waited too long for the background Chrome process ${limits.lineName}.`,
        ),
      );
    }
  });
}

export function sendSocketAnswer(socket: Socket, answer: unknown): void {
  socket.write(`${JSON.stringify(answer)}\n`);
  // end() closes only our side, so a caller that never closes would keep the
  // socket open. destroySoon() closes it fully once the answer is written.
  socket.destroySoon();
}
