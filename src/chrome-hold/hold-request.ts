// Reads the one request line a command sends to the Chrome hold, and sends
// the answer back. Kept apart from hold-chrome.ts so tests can run it.

import type { Socket } from "node:net";

export interface HoldRequestLimits {
  largestRequestCharacters: number;
  requestWaitMilliseconds: number;
}

export function getRequestLine(
  socket: Socket,
  limits: HoldRequestLimits,
): Promise<string> {
  let received = "";

  socket.setEncoding("utf8");
  socket.setTimeout(limits.requestWaitMilliseconds);

  return new Promise((resolve, reject) => {
    socket.on("data", receiveRequestChunk);
    socket.once("end", reportClosed);
    socket.once("timeout", reportSilent);
    socket.once("error", reject);

    function receiveRequestChunk(chunk: string): void {
      received += chunk;

      const newline = received.indexOf("\n");

      if (newline < 0) {
        const isRequestTooLong =
          received.length > limits.largestRequestCharacters;

        if (isRequestTooLong) {
          stopReading();
          reject(new Error("Chrome hold received a request that is too long."));
        }

        return;
      }

      stopReading();
      resolve(received.slice(0, newline));
    }

    function stopReading(): void {
      socket.off("data", receiveRequestChunk);
      socket.off("end", reportClosed);
      socket.off("timeout", reportSilent);
      // A held ask can run for many minutes after its request arrives.
      socket.setTimeout(0);
    }

    function reportClosed(): void {
      reject(new Error("Chrome hold received a closed ask."));
    }

    function reportSilent(): void {
      stopReading();
      reject(new Error("Chrome hold waited too long for a request."));
    }
  });
}

export function sendHoldAnswer(socket: Socket, answer: unknown): void {
  socket.write(`${JSON.stringify(answer)}\n`);
  // end() closes only our side, so a caller that never closes would keep the
  // socket open. destroySoon() closes it fully once the answer is written.
  socket.destroySoon();
}
