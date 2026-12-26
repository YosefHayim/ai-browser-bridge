// Checks how the tab hears the frames of a page's websocket, with a hand-made
// Playwright page and sockets that emit the way Playwright's do.
// See https://playwright.dev/docs/api/class-websocket

import { EventEmitter } from "node:events";
import type { Page } from "playwright-core";
import { describe, expect, test } from "vitest";
import { isSecureSocketOfHost, PlaywrightTab } from "./playwright-tab.ts";

class FakeSocket extends EventEmitter {
  private readonly socketUrl: string;

  constructor(socketUrl: string) {
    super();
    this.socketUrl = socketUrl;
  }

  url(): string {
    return this.socketUrl;
  }
}

class FakePage extends EventEmitter {}

function createTab(page: FakePage): PlaywrightTab {
  return new PlaywrightTab(page as unknown as Page);
}

function listenOnTab(tab: PlaywrightTab, heard: Array<string | Buffer>) {
  const listen = tab.onWebSocketFrame;

  if (listen == null) {
    throw new Error("The tab cannot listen.");
  }

  return listen.call(tab, "ws.chatgpt.com", function keepFrame(frame) {
    heard.push(frame);
  });
}

describe("PlaywrightTab.onWebSocketFrame", () => {
  test("hears a text frame and a binary frame", () => {
    const page = new FakePage();
    const heard: Array<string | Buffer> = [];

    listenOnTab(createTab(page), heard);

    const socket = new FakeSocket("wss://ws.chatgpt.com/p9/ws/user/1");

    page.emit("websocket", socket);
    socket.emit("framereceived", { payload: "text frame" });
    socket.emit("framereceived", { payload: Buffer.from("binary frame") });

    expect(heard).toEqual(["text frame", Buffer.from("binary frame")]);
  });

  test("hears sockets the page opens later, such as after a reload", () => {
    const page = new FakePage();
    const heard: Array<string | Buffer> = [];

    listenOnTab(createTab(page), heard);

    const firstSocket = new FakeSocket("wss://ws.chatgpt.com/a");
    const secondSocket = new FakeSocket("wss://ws.chatgpt.com/b");

    page.emit("websocket", firstSocket);
    firstSocket.emit("close");
    page.emit("websocket", secondSocket);
    secondSocket.emit("framereceived", { payload: "after reload" });

    expect(heard).toEqual(["after reload"]);
  });

  test.each([
    ["another host", "wss://example.com/ws"],
    [
      "a host that only starts with the name",
      "wss://ws.chatgpt.com.example.net/",
    ],
    ["a host that only ends with the name", "wss://not-ws.chatgpt.com/"],
    ["a plain ws socket", "ws://ws.chatgpt.com/"],
    ["an address that cannot be read", "not an address"],
  ])("ignores a socket on %s", (_caseName, socketUrl) => {
    const page = new FakePage();
    const heard: Array<string | Buffer> = [];

    listenOnTab(createTab(page), heard);

    const socket = new FakeSocket(socketUrl);

    page.emit("websocket", socket);
    socket.emit("framereceived", { payload: "frame" });

    expect(heard).toEqual([]);
    expect(socket.listenerCount("framereceived")).toBe(0);
  });

  test("stops listening to the page and every socket when stopped", () => {
    const page = new FakePage();
    const heard: Array<string | Buffer> = [];
    const stopListening = listenOnTab(createTab(page), heard);
    const socket = new FakeSocket("wss://ws.chatgpt.com/p9");

    page.emit("websocket", socket);
    stopListening();
    socket.emit("framereceived", { payload: "late frame" });
    page.emit("websocket", new FakeSocket("wss://ws.chatgpt.com/other"));

    expect(heard).toEqual([]);
    expect(page.listenerCount("websocket")).toBe(0);
    expect(socket.listenerCount("framereceived")).toBe(0);
  });

  test("does not stack listeners when it is started again after a stop", () => {
    const page = new FakePage();
    const heard: Array<string | Buffer> = [];
    const tab = createTab(page);
    const stopFirst = listenOnTab(tab, heard);

    stopFirst();
    listenOnTab(tab, heard);

    expect(page.listenerCount("websocket")).toBe(1);
  });
});

describe("isSecureSocketOfHost", () => {
  test("takes only a wss address of exactly that host", () => {
    expect(
      isSecureSocketOfHost("wss://ws.chatgpt.com/x", "ws.chatgpt.com"),
    ).toBe(true);
    expect(
      isSecureSocketOfHost("wss://WS.CHATGPT.COM/x", "ws.chatgpt.com"),
    ).toBe(true);
    expect(
      isSecureSocketOfHost("wss://ws.chatgpt.com@evil.test/", "ws.chatgpt.com"),
    ).toBe(false);
  });
});
