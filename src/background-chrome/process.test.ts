// Starts the real background process in a home folder of its own. It opens no
// Chrome, because no command asks it to.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, onTestFinished, test } from "vitest";
import { getSocketLocation } from "@/background-chrome/socket-location.ts";

const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
const tsxCli = join(packageRoot, "node_modules", "tsx", "dist", "cli.mjs");
const processScript = fileURLToPath(new URL("./process.ts", import.meta.url));

// A named pipe on Windows has no file to delete.
describe.skipIf(process.platform == "win32")("a new background process", () => {
  test("leaves the socket file of a running process that hangs up on it", async () => {
    // A short folder name: macOS limits a socket path to 104 characters.
    const home = await mkdtemp(join(tmpdir(), "bp-"));
    const { socketPath } = await getSocketLocation(process.platform, home);
    const runningProcess = createServer(function hangUp(connection) {
      connection.destroy();
    });

    onTestFinished(async function removeHome() {
      runningProcess.close();
      await rm(home, { recursive: true, force: true });
    });

    runningProcess.listen(socketPath);
    await once(runningProcess, "listening");

    const newProcess = spawn(process.execPath, [tsxCli, processScript], {
      cwd: packageRoot,
      env: { ...process.env, HOME: home },
      stdio: "ignore",
    });

    onTestFinished(function stopNewProcess() {
      newProcess.kill();
    });

    const [exitCode] = await once(newProcess, "exit");

    expect(exitCode).toBe(1);
    expect(existsSync(socketPath)).toBe(true);
  }, 20_000);
});
