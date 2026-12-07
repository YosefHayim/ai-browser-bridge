import { describe, expect, test } from "vitest";
import { findBridgeChromeProcessIds } from "./bridge-chrome-processes.ts";

describe("findBridgeChromeProcessIds", () => {
  const profileRoot = "/Users/ada/.ai-browser-bridge/chrome-profile";

  test("finds only the main bridge Chrome process", () => {
    const processList = [
      "  101 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      `  202 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9333 --user-data-dir=${profileRoot} --no-first-run`,
      `  303 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper --type=renderer --remote-debugging-port=9333 --user-data-dir=${profileRoot}`,
      "  404 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222",
      `  505 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9333 --user-data-dir=${profileRoot}-old`,
      "",
    ].join("\n");

    const processIds = findBridgeChromeProcessIds(
      processList,
      profileRoot,
      9333,
    );

    expect(processIds).toEqual([202]);
  });

  test("finds a bridge Chrome whose profile flag ends the line", () => {
    const processList = `606 chrome.exe --remote-debugging-port=9333 --user-data-dir=${profileRoot}`;

    const processIds = findBridgeChromeProcessIds(
      processList,
      profileRoot,
      9333,
    );

    expect(processIds).toEqual([606]);
  });
});
