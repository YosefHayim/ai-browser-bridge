// Lets a command check that the listener at the hold address is this user's
// own Chrome hold before it sends a prompt.
// The command sends a fresh random challenge. The hold answers with an HMAC of
// that challenge made with the private hold key. Only a program that can read
// the key can answer, and the key itself never crosses the socket.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Socket } from "node:net";
import { getHoldLine } from "@/chrome-hold/hold-line.ts";

// 32 random bytes written as 64 lower-case hex characters.
const challengePattern = /^[0-9a-f]{64}$/;
const challengeBytes = 32;
// The hold answers new sockets at once, even while it runs a long ask.
const proofWaitMilliseconds = 30_000;
const largestProofLineCharacters = 200;

export function getHoldProof(holdKey: Buffer, challenge: string): string {
  return createHmac("sha256", holdKey)
    .update(`chrome hold proof:${challenge}`)
    .digest("hex");
}

// Run by the hold on each new socket, before it reads the request.
export async function sendHoldProof(
  socket: Socket,
  holdKey: Buffer,
): Promise<void> {
  const challenge = await getHoldLine(socket, {
    lineName: "challenge",
    largestLineCharacters: largestProofLineCharacters,
    lineWaitMilliseconds: proofWaitMilliseconds,
  });
  const isChallengeValid = challengePattern.test(challenge);

  if (!isChallengeValid) {
    throw new Error("Chrome hold received a challenge it could not read.");
  }

  socket.write(`${getHoldProof(holdKey, challenge)}\n`);
}

// Run by a command right after it connects. Closes the socket and throws when
// the listener cannot prove it holds the key.
export async function checkHoldProof(
  socket: Socket,
  holdKey: Buffer,
): Promise<void> {
  const challenge = randomBytes(challengeBytes).toString("hex");
  const expectedProof = Buffer.from(getHoldProof(holdKey, challenge));

  socket.write(`${challenge}\n`);

  let receivedProof: Buffer;

  try {
    const proofLine = await getHoldLine(socket, {
      lineName: "proof",
      largestLineCharacters: largestProofLineCharacters,
      lineWaitMilliseconds: proofWaitMilliseconds,
    });

    receivedProof = Buffer.from(proofLine);
  } catch (error) {
    socket.destroy();
    throw error;
  }

  const isProofLengthRight = receivedProof.length == expectedProof.length;
  const isProofRight =
    isProofLengthRight && timingSafeEqual(receivedProof, expectedProof);

  if (!isProofRight) {
    socket.destroy();
    throw new Error(
      "Something is listening at the Chrome hold address but cannot prove it is your bridge hold, so nothing was sent to it. If a bridge hold is still running from before hold-key changed, stop that hold-chrome process and run the command again. On Windows another user may have taken the pipe name: stop any bridge hold-chrome process, delete ~/.ai-browser-bridge/hold-key, and run the command again.",
    );
  }
}
