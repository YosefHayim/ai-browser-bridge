// Opens the socket of the background Chrome process, for the commands and for a
// new process that looks for one already running.

import { createConnection, type Socket } from "node:net";
import { checkKeyProof } from "@/background-chrome/key-proof.ts";
import { SocketClosedEarlyError } from "@/background-chrome/socket-line.ts";
import type { SocketLocation } from "@/background-chrome/socket-location.ts";

export async function openSocketAt(
  socketPath: string,
): Promise<Socket | undefined> {
  return await new Promise((resolve) => {
    const socket = createConnection(socketPath);

    socket.once("connect", reportOpen);
    socket.once("error", reportClosed);

    function reportOpen(): void {
      socket.off("error", reportClosed);
      resolve(socket);
    }

    function reportClosed(): void {
      socket.destroy();
      resolve(undefined);
    }
  });
}

// Checks the key proof of the background process before anything is sent.
// Undefined means no process is listening yet, or the one that was listening is
// leaving after an update. It has read no call, so a new process can take it.
export async function openCheckedSocket(
  socketLocation: SocketLocation,
): Promise<Socket | undefined> {
  const socket = await openSocketAt(socketLocation.socketPath);

  if (socket == null) {
    return undefined;
  }

  try {
    await checkKeyProof(socket, socketLocation.socketKey);
  } catch (error) {
    if (error instanceof SocketClosedEarlyError) {
      return undefined;
    }

    throw error;
  }

  return socket;
}
