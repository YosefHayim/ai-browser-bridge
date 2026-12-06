// Opens a temporary HTTPS address to the local MCP server.
// ChatGPT uses that address when it cannot reach localhost.

import { type ChildProcess, spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { isWhitespaceCharacter } from "@/parse/text-characters.ts";

export interface NgrokTunnelHandle {
  url: string;
  close(): Promise<void>;
}

export async function startNgrokTunnel(
  localMcpUrl: string,
): Promise<NgrokTunnelHandle> {
  const tunnelTimeoutMilliseconds = 20_000;
  const localUrl = new URL(localMcpUrl);
  const token = localUrl.searchParams.get("token");
  const isTokenMissing = token == null;

  if (isTokenMissing) throw new Error("Local MCP URL is missing its token");

  const child = spawn(
    "ngrok",
    ["http", localUrl.port, "--log=stdout", "--log-level=info"],
    {
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const outputStream = requireStream(child.stdout, "stdout");
  const errorStream = requireStream(child.stderr, "stderr");

  return await new Promise<NgrokTunnelHandle>(publishTunnel);

  function publishTunnel(
    finish: (handle: NgrokTunnelHandle) => void,
    reject: (error: Error) => void,
  ): void {
    var ngrokLog = "";
    var processErrors = "";
    var isSettled = false;
    const timeout = setTimeout(reportTimeout, tunnelTimeoutMilliseconds);

    outputStream.setEncoding("utf8");
    errorStream.setEncoding("utf8");
    outputStream.on("data", receivePublishedAddress);
    errorStream.on("data", collectProcessError);
    child.on("error", reportChildError);
    child.on("close", reportEarlyExit);

    function receivePublishedAddress(chunk: string): void {
      ngrokLog += chunk;

      const publicAddress = pickNgrokAddress(ngrokLog);

      if (publicAddress == null) return;

      finishSuccess(publicAddress);
    }

    function collectProcessError(chunk: string): void {
      processErrors += chunk;
    }

    function reportTimeout(): void {
      finishFailure("Timed out waiting for ngrok URL");
    }

    function reportChildError(error: Error): void {
      finishFailure(error.message);
    }

    function reportEarlyExit(code: number | null): void {
      const isAlreadySettled = isSettled;

      if (isAlreadySettled) return;

      finishFailure(
        `ngrok exited before publishing a URL (code ${code ?? "unknown"}): ${processErrors.trim()}`,
      );
    }

    function finishSuccess(publicAddress: string): void {
      const isAlreadySettled = isSettled;

      if (isAlreadySettled) return;

      isSettled = true;
      clearTimeout(timeout);

      const publicBaseUrl = trimTrailingSlashes(publicAddress);

      finish({
        url: `${publicBaseUrl}/mcp?token=${token}`,
        close: closeTunnel,
      });
    }

    function finishFailure(failureMessage: string): void {
      const isAlreadySettled = isSettled;

      if (isAlreadySettled) return;

      isSettled = true;
      clearTimeout(timeout);
      void closeTunnel();
      reject(new Error(failureMessage));
    }

    function closeTunnel(): Promise<void> {
      return closeNgrokProcess(child);
    }
  }
}

function requireStream(candidate: Readable | null, label: string): Readable {
  const isMissing = candidate == null;

  if (isMissing) throw new Error(`ngrok did not expose ${label}`);

  return candidate;
}

async function closeNgrokProcess(child: ChildProcess): Promise<void> {
  const hasExited = child.exitCode != null;

  if (hasExited) return;

  const hasSignal = child.signalCode != null;

  if (hasSignal) return;

  const stopTimeoutMilliseconds = 2_000;
  await new Promise<void>(stopProcess);

  function stopProcess(finish: () => void): void {
    child.once("close", reportClosed);
    child.kill("SIGTERM");
    setTimeout(finish, stopTimeoutMilliseconds);

    function reportClosed(): void {
      finish();
    }
  }
}

// The first https address in ngrok's log that contains ".ngrok".
// `tunnel https://abc.ngrok-free.app.` gives "https://abc.ngrok-free.app".
function pickNgrokAddress(ngrokLog: string): string | undefined {
  const marker = "https://";
  const lowerLog = ngrokLog.toLowerCase();
  var searchFrom = 0;
  var end = 0;

  while (searchFrom < ngrokLog.length) {
    const start = lowerLog.indexOf(marker, searchFrom);

    if (start < 0) return undefined;

    end = start + marker.length;

    while (end < ngrokLog.length) {
      const character = ngrokLog[end];

      if (character == null) break;
      if (isWhitespaceCharacter(character)) break;
      if (character == '"' || character == "'") break;

      end += 1;
    }

    const address = ngrokLog.slice(start, end);

    if (address.toLowerCase().includes(".ngrok")) {
      return trimTrailingPunctuation(address);
    }

    searchFrom = start + marker.length;
  }

  return undefined;
}

// Drops a period, comma, or closing parenthesis stuck to the end of a URL.
// "https://abc.ngrok.app." becomes "https://abc.ngrok.app".
function trimTrailingPunctuation(address: string): string {
  let end = address.length;

  while (end > 0) {
    const character = address[end - 1];

    if (character != "." && character != "," && character != ")") break;

    end -= 1;
  }

  return address.slice(0, end);
}

// Drops slashes from the end of a published address.
// "https://abc.ngrok.app/" becomes "https://abc.ngrok.app".
function trimTrailingSlashes(address: string): string {
  let end = address.length;

  while (end > 0) {
    if (address[end - 1] != "/") break;

    end -= 1;
  }

  return address.slice(0, end);
}
