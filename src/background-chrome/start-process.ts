// Starts the background process that keeps Chrome connected, and waits until it
// answers on its socket.

import { spawn } from "node:child_process";
import type { Socket } from "node:net";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { openCheckedSocket } from "@/background-chrome/open-socket.ts";
import {
  getSocketLocation,
  type SocketLocation,
} from "@/background-chrome/socket-location.ts";
import { webhookUrlVariable } from "@/cli/settings.ts";

const startWaitMilliseconds = 120_000;

// Several commands may start at once. Starting the process first stops each one
// from starting a process of its own.
export async function startBackgroundChromeIfClosed(): Promise<void> {
  const socketLocation = await getSocketLocation();
  const openSocket = await openCheckedSocket(socketLocation);

  if (openSocket != null) {
    openSocket.destroy();
    return;
  }

  startBackgroundChrome();

  const startedSocket = await waitForBackgroundChrome(socketLocation);

  startedSocket.destroy();
}

export function startBackgroundChrome(): void {
  // From source the process script is TypeScript and runs through tsx.
  // The npm package runs the built hold-chrome.mjs that sits beside this file.
  const isRunningFromTypeScript = import.meta.url.endsWith(".ts");

  if (isRunningFromTypeScript) {
    const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
    const tsxCli = join(packageRoot, "node_modules", "tsx", "dist", "cli.mjs");
    const sourceScript = fileURLToPath(
      new URL("./process.ts", import.meta.url),
    );
    const sourceProcess = spawn(process.execPath, [tsxCli, sourceScript], {
      detached: true,
      stdio: "ignore",
      cwd: packageRoot,
      env: createProcessEnvironment(process.env),
    });

    sourceProcess.unref();
    return;
  }

  const builtScript = fileURLToPath(
    new URL("./hold-chrome.mjs", import.meta.url),
  );
  const builtProcess = spawn(process.execPath, [builtScript], {
    detached: true,
    stdio: "ignore",
    env: createProcessEnvironment(process.env),
  });

  builtProcess.unref();
}

// The process lives on after this command and never sends webhooks, so it does
// not keep a webhook address that may hold a secret.
export function createProcessEnvironment(
  commandEnvironment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const processEnvironment = { ...commandEnvironment };

  delete processEnvironment[webhookUrlVariable];

  return processEnvironment;
}

export async function waitForBackgroundChrome(
  socketLocation: SocketLocation,
): Promise<Socket> {
  const deadline = Date.now() + startWaitMilliseconds;
  let socket = await openCheckedSocket(socketLocation);

  while (socket == null && Date.now() < deadline) {
    await setTimeout(200);
    socket = await openCheckedSocket(socketLocation);
  }

  if (socket == null) {
    throw new Error("The shared Chrome connection did not open.");
  }

  return socket;
}
