import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createServer as createTcpServer } from "node:net";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  chromeUserDataDirectory,
  diagnoseChrome,
  inspectDebugPort,
  listChromeExecutablePaths,
  probeDebugPort,
  readBrowserSocketAddress,
} from "./chrome-doctor.ts";

describe("listChromeExecutablePaths", () => {
  test("uses the standard macOS install locations", () => {
    const executablePaths = listChromeExecutablePaths("darwin", {
      HOME: "/Users/ada",
    });

    expect(executablePaths).toContain(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    );
    expect(executablePaths).toContain(
      join(
        "/Users/ada",
        "Applications",
        "Google Chrome.app",
        "Contents",
        "MacOS",
        "Google Chrome",
      ),
    );
  });

  test("uses the standard Windows install locations", () => {
    const executablePaths = listChromeExecutablePaths("win32", {
      PROGRAMFILES: "C:\\Program Files",
      "PROGRAMFILES(X86)": "C:\\Program Files (x86)",
      LOCALAPPDATA: "C:\\Users\\Ada\\AppData\\Local",
    });

    expect(executablePaths).toContain(
      join(
        "C:\\Program Files",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    );
    expect(executablePaths).toContain(
      join(
        "C:\\Program Files (x86)",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    );
    expect(executablePaths).toContain(
      join(
        "C:\\Users\\Ada\\AppData\\Local",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    );
  });

  test("uses the standard Ubuntu and Linux install locations", () => {
    const executablePaths = listChromeExecutablePaths("linux", {});

    expect(executablePaths).toContain("/usr/bin/google-chrome");
    expect(executablePaths).toContain("/usr/bin/google-chrome-stable");
    expect(executablePaths).toContain("/opt/google/chrome/chrome");
  });
});

describe("diagnoseChrome", () => {
  test("always returns setup guidance", () => {
    const chromeReport = diagnoseChrome();

    expect(chromeReport.guidanceLines.length).toBeGreaterThan(0);
  });
});

describe("probeDebugPort", () => {
  test("reports a closed debug port", async () => {
    // 65534 is intentionally outside Chrome's usual debugging port range.
    const isOpen = await probeDebugPort(65_534);

    expect(isOpen).toBe(false);
  });

  test("reports a listening debug port", async () => {
    const listener = createTcpServer();
    const port = await listenOnEphemeralPort(listener);

    try {
      expect(await probeDebugPort(port)).toBe(true);
    } finally {
      await new Promise<void>(finishClose);
    }

    function finishClose(finish: () => void): void {
      listener.close(finish);
    }
  });
});

describe("readBrowserSocketAddress", () => {
  test("builds the websocket from Chrome's two-line port file", () => {
    const address = readBrowserSocketAddress(
      "9222\n/devtools/browser/abc",
      9222,
    );

    expect(address).toBe("ws://127.0.0.1:9222/devtools/browser/abc");
  });

  test("ignores a websocket published for a different port", () => {
    const address = readBrowserSocketAddress(
      "58134\n/devtools/browser/other",
      9222,
    );

    expect(address).toBeUndefined();
  });

  test("rejects a port that is not a decimal integer", () => {
    const address = readBrowserSocketAddress("0x10\n/devtools/browser/abc", 16);

    expect(address).toBeUndefined();
  });
});

describe("chromeUserDataDirectory", () => {
  test("uses the macOS directory that holds DevToolsActivePort", () => {
    const directory = chromeUserDataDirectory("darwin", {
      HOME: "/Users/ada",
    });

    expect(directory).toBe(
      "/Users/ada/Library/Application Support/Google/Chrome",
    );
  });
});

describe("inspectDebugPort", () => {
  test("reports a closed endpoint", async () => {
    // 65534 is intentionally outside Chrome's usual debugging port range.
    const status = await inspectDebugPort(65_534);

    expect(status).toBe("closed");
  });

  test("reports a ready CDP endpoint", async () => {
    await withVersionEndpoint(200, async (port) => {
      expect(await inspectDebugPort(port)).toBe("ready");
    });
  });

  test("reports an endpoint that is waiting for Chrome approval", async () => {
    await withVersionEndpoint(404, async (port) => {
      expect(await inspectDebugPort(port)).toBe("awaiting-approval");
    });
  });
});

async function listenOnEphemeralPort(
  listener: ReturnType<typeof createTcpServer>,
): Promise<number> {
  await new Promise<void>(finishListen);
  const address = listener.address();
  const isAddressObject = typeof address == "object";
  let port = 0;
  if (isAddressObject && address != null) port = address.port;

  return port;

  function finishListen(finish: () => void): void {
    listener.listen(0, "127.0.0.1", finish);
  }
}

async function withVersionEndpoint(
  status: number,
  check: (port: number) => Promise<void>,
): Promise<void> {
  const server = createHttpServer(answerVersionProbe);
  const port = await listenOnHttpPort(server);

  try {
    await check(port);
  } finally {
    await new Promise<void>(finishClose);
  }

  function answerVersionProbe(
    _request: IncomingMessage,
    reply: ServerResponse,
  ): void {
    reply.writeHead(status);
    reply.end("{}");
  }

  function finishClose(finish: () => void): void {
    server.close(finish);
  }
}

async function listenOnHttpPort(
  server: ReturnType<typeof createHttpServer>,
): Promise<number> {
  await new Promise<void>(finishListen);
  const address = server.address();
  const isAddressObject = typeof address == "object";
  let port = 0;
  if (isAddressObject && address != null) port = address.port;

  return port;

  function finishListen(finish: () => void): void {
    server.listen(0, "127.0.0.1", finish);
  }
}
