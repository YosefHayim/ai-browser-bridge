import { describe, expect, test } from "vitest";
import { isLoopbackCdpUrl, isPortNumber } from "./cdp-address.ts";

describe("isPortNumber", () => {
  test("accepts whole numbers from 1 to 65535", () => {
    expect(isPortNumber(1)).toBe(true);
    expect(isPortNumber(9333)).toBe(true);
    expect(isPortNumber(65535)).toBe(true);
  });

  test("refuses numbers outside the port range", () => {
    expect(isPortNumber(0)).toBe(false);
    expect(isPortNumber(65536)).toBe(false);
    expect(isPortNumber(93.5)).toBe(false);
    expect(isPortNumber(Number.NaN)).toBe(false);
  });
});

describe("isLoopbackCdpUrl", () => {
  test("accepts addresses on this computer", () => {
    expect(isLoopbackCdpUrl("http://127.0.0.1:9333")).toBe(true);
    expect(isLoopbackCdpUrl("ws://localhost:9333/devtools/browser/abc")).toBe(
      true,
    );
    expect(isLoopbackCdpUrl("http://[::1]:9333")).toBe(true);
  });

  test("refuses another computer, a login, or another scheme", () => {
    expect(isLoopbackCdpUrl("http://192.168.1.20:9333")).toBe(false);
    expect(isLoopbackCdpUrl("http://localhost.example.com:9333")).toBe(false);
    expect(isLoopbackCdpUrl("http://user:pass@127.0.0.1:9333")).toBe(false);
    expect(isLoopbackCdpUrl("file:///etc/passwd")).toBe(false);
    expect(isLoopbackCdpUrl("not a url")).toBe(false);
  });
});

describe("isLoopbackCdpUrl other ways to write an address", () => {
  test("reads number forms of 127.0.0.1 and upper-case localhost", () => {
    expect(isLoopbackCdpUrl("http://2130706433:9333")).toBe(true);
    expect(isLoopbackCdpUrl("http://0x7f.1:9333")).toBe(true);
    expect(isLoopbackCdpUrl("http://LOCALHOST:9333")).toBe(true);
  });

  test("refuses addresses that only look local", () => {
    expect(isLoopbackCdpUrl("http://[::ffff:127.0.0.1]:9333")).toBe(false);
    expect(isLoopbackCdpUrl("http://localhost.:9333")).toBe(false);
    expect(isLoopbackCdpUrl("http://0.0.0.0:9333")).toBe(false);
    expect(isLoopbackCdpUrl("http://127.0.0.2:9333")).toBe(false);
  });
});
