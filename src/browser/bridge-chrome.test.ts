import { chmod, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  BRIDGE_DEBUG_PORT,
  type BridgeChromeLaunch,
  getBridgeChromeCommand,
  getBridgeChromeProfileRoot,
  getBridgePortStatus,
  isBridgeChromeShown,
  listBridgeChromeArguments,
  openBridgeChrome,
  SHOW_CHROME_VARIABLE,
} from "./bridge-chrome.ts";

describe("listBridgeChromeArguments", () => {
  test("opens the bridge profile on its own debugging port", () => {
    const profileRoot = getBridgeChromeProfileRoot("/Users/ada");
    const chromeArguments = listBridgeChromeArguments(
      profileRoot,
      BRIDGE_DEBUG_PORT,
    );

    // Windows writes this path with "\", so join it the way the system does.
    expect(profileRoot).toBe(
      join("/Users/ada", ".ai-browser-bridge", "chrome-profile"),
    );
    expect(chromeArguments).toContain(
      `--remote-debugging-port=${BRIDGE_DEBUG_PORT}`,
    );
    expect(chromeArguments).not.toContain("--remote-allow-origins=*");
    expect(chromeArguments).toContain(`--user-data-dir=${profileRoot}`);
    expect(chromeArguments.join(" ")).not.toContain("Application Support");
  });

  test("always opens the signed-in Default profile, never the last one used", () => {
    const chromeArguments = listBridgeChromeArguments(
      "/Users/ada/.ai-browser-bridge/chrome-profile",
      BRIDGE_DEBUG_PORT,
    );

    expect(chromeArguments).toContain("--profile-directory=Default");
  });
});

describe("getBridgeChromeCommand", () => {
  test("starts a new Chrome on macOS instead of the one already open", () => {
    const profileRoot = getBridgeChromeProfileRoot("/Users/ada");
    const chromeArguments = listBridgeChromeArguments(
      profileRoot,
      BRIDGE_DEBUG_PORT,
    );
    const command = getBridgeChromeCommand("darwin", chromeArguments, true);

    expect(command.command).toBe("open");
    expect(command.args.slice(0, 3)).toEqual([
      "-na",
      "Google Chrome",
      "--args",
    ]);
    expect(command.args).toContain(`--user-data-dir=${profileRoot}`);
  });

  test("starts the bridge Chrome hidden and behind the user's work unless asked to show it", () => {
    const chromeArguments = listBridgeChromeArguments(
      "/profile",
      BRIDGE_DEBUG_PORT,
    );
    const command = getBridgeChromeCommand("darwin", chromeArguments, false);

    expect(command.args.slice(0, 2)).toEqual(["-gjna", "Google Chrome"]);
  });
});

describe("isBridgeChromeShown", () => {
  test("keeps the bridge Chrome hidden by default", () => {
    expect(isBridgeChromeShown({})).toBe(false);
  });

  test("shows the bridge Chrome when --show set the variable", () => {
    expect(isBridgeChromeShown({ [SHOW_CHROME_VARIABLE]: "1" })).toBe(true);
  });
});

describe("openBridgeChrome", () => {
  test("does not launch Chrome when the debugging port is already open", async () => {
    const launch = createRecordingLaunch(async () => true);
    const endpoint = await openBridgeChrome(launch);

    expect(endpoint).toBe(`http://127.0.0.1:${BRIDGE_DEBUG_PORT}`);
    expect(launch.started).toEqual([]);
  });

  test("launches Chrome once and waits until the debugging port answers", async () => {
    let checks = 0;
    const launch = createRecordingLaunch(async () => {
      checks += 1;

      return checks > 1;
    });
    const endpoint = await openBridgeChrome(launch);

    expect(endpoint).toBe(`http://127.0.0.1:${BRIDGE_DEBUG_PORT}`);
    expect(launch.started).toHaveLength(1);
    expect(launch.started[0]).toContain(
      `--user-data-dir=${launch.profileRoot}`,
    );
  });

  test("reports a bridge Chrome that never opens its port", async () => {
    const launch = createRecordingLaunch(async () => false);

    launch.waitMilliseconds = 0;

    await expect(openBridgeChrome(launch)).rejects.toThrow(
      "The bridge Chrome did not open its debugging port.",
    );
    expect(launch.started).toHaveLength(1);
  });
});

describe("getBridgePortStatus", () => {
  test("reports the bridge port ready only when the version page answers", async () => {
    const open = await getBridgePortStatus({
      port: BRIDGE_DEBUG_PORT,
      isVersionReady: async () => true,
    });
    const closed = await getBridgePortStatus({
      port: BRIDGE_DEBUG_PORT,
      isVersionReady: async () => false,
    });

    expect(open).toBe("ready");
    expect(closed).toBe("closed");
  });
});

function createRecordingLaunch(
  isVersionReady: (endpoint: string) => Promise<boolean>,
): BridgeChromeLaunch & { started: string[][] } {
  const started: string[][] = [];
  const launch: BridgeChromeLaunch & { started: string[][] } = {
    port: BRIDGE_DEBUG_PORT,
    profileRoot: join(tmpdir(), "bridge-chrome-unit"),
    isVersionReady: isVersionReady,
    launch: remember,
    waitMilliseconds: 2_000,
    started,
  };

  return launch;

  function remember(chromeArguments: string[]): void {
    started.push(chromeArguments);
  }
}

describe("openBridgeChrome profile folder", () => {
  test.skipIf(process.platform == "win32")(
    "closes an older profile folder even when Chrome is already open",
    async () => {
      const profileRoot = await mkdtemp(join(tmpdir(), "bridge-profile-"));
      const launch = createRecordingLaunch(async () => true);

      launch.profileRoot = profileRoot;
      await chmod(profileRoot, 0o755);

      try {
        await openBridgeChrome(launch);

        const folderStats = await stat(profileRoot);

        expect(folderStats.mode & 0o777).toBe(0o700);
        expect(launch.started).toEqual([]);
      } finally {
        await rm(profileRoot, { recursive: true, force: true });
      }
    },
  );
});
