import { describe, expect, test } from "vitest";
import { parseAskRequest } from "@/background-chrome/parse-ask.ts";
import { parseBackgroundChromeCall } from "@/background-chrome/parse-call.ts";

describe("parseAskRequest", () => {
  test("reads the ask that a later command sends to the open Chrome connection", () => {
    const request = parseAskRequest(
      JSON.stringify({
        prompt: "Reply with the two words morning light.",
        target: { query: "kept" },
        limits: { startNew: false, timeoutMs: 90_000 },
      }),
    );

    expect(request.prompt).toBe("Reply with the two words morning light.");
    expect(request.target.query).toBe("kept");
    expect(request.limits.startNew).toBe(false);
    expect(request.limits.timeoutMs).toBe(90_000);
  });

  test("reads a separate-tab ask for a new chat", () => {
    const askRequest = parseAskRequest(
      JSON.stringify({
        prompt: "hello",
        target: {},
        limits: { startNew: true, separateTab: true },
      }),
    );

    expect(askRequest.limits.separateTab).toBe(true);
  });

  test("refuses a separate-tab ask for an open chat", () => {
    const askLine = JSON.stringify({
      prompt: "hello",
      target: {},
      limits: { startNew: false, separateTab: true },
    });

    expect(() => parseAskRequest(askLine)).toThrow(
      "Background Chrome process received a separate-tab ask for an open chat.",
    );
  });

  test("refuses a separate-tab flag that is not true or false", () => {
    const askLine = JSON.stringify({
      prompt: "hello",
      target: {},
      limits: { startNew: true, separateTab: "yes" },
    });

    expect(() => parseAskRequest(askLine)).toThrow(
      "Background Chrome process received an ask it could not read.",
    );
  });
});

describe("the Chrome address of an ask", () => {
  function createAskLine(limits: object): string {
    return JSON.stringify({
      prompt: "hello",
      target: {},
      limits: { startNew: true, ...limits },
    });
  }

  test("refuses a port outside 1 to 65535", () => {
    expect(() => parseAskRequest(createAskLine({ debugPort: 70_000 }))).toThrow(
      "outside 1 to 65535",
    );
    expect(() => parseAskRequest(createAskLine({ debugPort: 0 }))).toThrow(
      "outside 1 to 65535",
    );
  });

  test("refuses a CDP URL on another computer", () => {
    expect(() =>
      parseAskRequest(createAskLine({ cdpUrl: "http://203.0.113.9:9222" })),
    ).toThrow();
    expect(() =>
      parseBackgroundChromeCall(
        JSON.stringify({
          kind: "ask",
          address: { cdpUrl: "ws://203.0.113.9:9222" },
          ask: { prompt: "hello", target: {}, limits: { startNew: true } },
        }),
      ),
    ).toThrow();
  });

  test("keeps a local CDP URL", () => {
    const askRequest = parseAskRequest(
      createAskLine({ cdpUrl: "http://127.0.0.1:9333" }),
    );

    expect(askRequest.limits.cdpUrl).toBe("http://127.0.0.1:9333");
  });
});
