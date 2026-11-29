import { type ChildProcess, spawn } from "node:child_process";
import type { Readable } from "node:stream";

export interface NgrokTunnelHandle {
  url: string;
  close(): Promise<void>;
}

export async function startNgrokTunnel(localMcpUrl: string): Promise<NgrokTunnelHandle> {
  const tunnelTimeoutMilliseconds = 20_000;
  const localUrl = new URL(localMcpUrl);
  const token = localUrl.searchParams.get("token");
  const isTokenMissing = token == null;
  if (isTokenMissing) throw new Error("Local MCP URL is missing its token");

  const child = spawn("ngrok", ["http", localUrl.port, "--log=stdout", "--log-level=info"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const outputStream = requireStream(child.stdout, "stdout");
  const errorStream = requireStream(child.stderr, "stderr");

  return await new Promise<NgrokTunnelHandle>(publishTunnel);

  function publishTunnel(
    finish: (handle: NgrokTunnelHandle) => void,
    reject: (error: Error) => void,
  ): void {
    let publishedOutput = "";
    let processErrors = "";
    let isSettled = false;
    const timeout = setTimeout(reportTimeout, tunnelTimeoutMilliseconds);

    outputStream.setEncoding("utf8");
    errorStream.setEncoding("utf8");
    outputStream.on("data", readPublishedAddress);
    errorStream.on("data", collectProcessError);
    child.on("error", reportChildError);
    child.on("close", reportEarlyExit);

    function readPublishedAddress(chunk: string): void {
      publishedOutput += chunk;

      // ngrok logs the public URL on stdout; require `.ngrok` and stop at whitespace or quotes.
      const addressLine = /https:\/\/[^\s"']+\.ngrok[^\s"']*/i.exec(publishedOutput);
      const isAddressFound = addressLine != null;
      if (isAddressFound == false) return;

      // Index 0 is the whole URL match; strip sentence punctuation that ngrok appends in logs.
      const publicAddress = addressLine[0].replace(/[.,)]+$/, "");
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

      // Remove trailing slashes so the MCP path is appended exactly once.
      const publicBaseUrl = publicAddress.replace(/\/+$/, "");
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
