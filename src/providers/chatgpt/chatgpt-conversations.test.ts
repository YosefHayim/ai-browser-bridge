import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { SidebarConversation } from "@/providers/sites/chat-site.ts";
import {
  findConversationId,
  isExactConversationId,
  openConversation,
} from "./chatgpt-conversations.ts";

class NavigationPage implements ChromeTab {
  readonly navigations: string[] = [];
  clearOnClick = false;
  holdUrl = false;
  private currentUrl: string;

  constructor(currentUrl: string) {
    this.currentUrl = currentUrl;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.navigations.push(url);

    if (this.holdUrl) {
      return;
    }

    this.currentUrl = url;
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(): Promise<boolean> {
    return false;
  }

  async clickFirst(): Promise<boolean> {
    return false;
  }

  async pressEnter(): Promise<void> {}

  async pressEscape(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  async clickText(): Promise<boolean> {
    return false;
  }

  async hover(): Promise<boolean> {
    return false;
  }

  async setInputFiles(): Promise<boolean> {
    return false;
  }

  async evaluate<Expected>(): Promise<Expected> {
    if (this.clearOnClick) {
      this.currentUrl = "https://chatgpt.com/";

      return true as Expected;
    }

    return [] as Expected;
  }

  async close(): Promise<void> {}
}

describe("openConversation", () => {
  test("keeps the open Conversation when no id is requested", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/existing");

    await openConversation(page);

    expect(page.navigations).toEqual([]);
  });

  test("opens home when the page is not a Conversation", async () => {
    const page = new NavigationPage("https://chatgpt.com/plugins");

    await openConversation(page);

    expect(page.navigations).toEqual(["https://chatgpt.com/"]);
  });

  test("starts a new Conversation from the open one when asked", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/existing");

    await openConversation(page, undefined, true);

    expect(page.navigations).toEqual(["https://chatgpt.com/"]);
  });

  test("leaves the current conversation when New chat clears the address", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/existing");

    page.clearOnClick = true;

    await openConversation(page, undefined, true);

    expect(page.navigations).toEqual([]);
    expect(page.url()).toBe("https://chatgpt.com/");
  });

  test("sends nothing when a new chat stays on the open conversation", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/existing");

    page.holdUrl = true;

    await expect(openConversation(page, undefined, true)).rejects.toThrow(
      "Nothing was sent",
    );
  });

  test("continues one matching title and keeps an id", () => {
    const conversations = [
      createSidebarConversation("aaa", "Bridge notes"),
      createSidebarConversation("bbb", "Bridge plan"),
      createSidebarConversation("ccc", "Release checklist"),
    ];

    expect(findConversationId(conversations, "aaa")).toBe("aaa");
    expect(findConversationId(conversations, "Release checklist")).toBe("ccc");
    expect(findConversationId(conversations, "notes")).toBe("aaa");
    expect(() => findConversationId(conversations, "bridge")).toThrow(
      "aaa Bridge notes 1000",
    );
    expect(() => findConversationId(conversations, "bridge")).toThrow("bbb");
    expect(() => findConversationId(conversations, "missing title")).toThrow(
      "No conversation matches",
    );
  });

  test("uses a conversation id that is not in the sidebar", () => {
    const id = "11111111-1111-4111-8111-111111111111";

    expect(findConversationId([], id)).toBe(id);
    expect(
      findConversationId([], `https://chatgpt.com/c/${id}?model=gpt`),
    ).toBe(id);
  });

  test("keeps the requested Conversation open", async () => {
    const page = new NavigationPage("https://chatgpt.com/c/wanted");

    await openConversation(page, "wanted");

    expect(page.navigations).toEqual([]);
  });
});

function createSidebarConversation(
  id: string,
  title: string,
): SidebarConversation {
  return { id, title, href: `https://chatgpt.com/c/${id}` };
}

describe("isExactConversationId", () => {
  const savedChatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";

  test("accepts a whole saved or unsaved id", () => {
    expect(isExactConversationId(savedChatId)).toBe(true);
    expect(isExactConversationId(`local-chatgpt:${savedChatId}`)).toBe(true);
  });

  test("refuses a title, part of an id, or an id in capitals", () => {
    const refusedIds = [
      "",
      "  ",
      "local-chatgpt",
      "local-chatgpt:",
      "../x",
      savedChatId.toUpperCase(),
      `${savedChatId}x`,
      savedChatId.slice(0, 20),
      "Trip plan",
    ];

    for (const refusedId of refusedIds) {
      expect(isExactConversationId(refusedId)).toBe(false);
    }
  });
});
