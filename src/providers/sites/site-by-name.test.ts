import { describe, expect, test } from "vitest";
import { parseSiteId } from "./chat-site.ts";
import { getSiteByName, requireChatGptCommand } from "./site-by-name.ts";

describe("getSiteByName", () => {
  test("keeps ChatGPT when the name is omitted", () => {
    expect(getSiteByName(undefined).id).toBe("chatgpt");
    expect(getSiteByName(undefined).label).toBe("Chatgpt");
    expect(getSiteByName("chatgpt").id).toBe("chatgpt");
  });

  test("opens Claude when the name is claude", () => {
    expect(getSiteByName("claude").id).toBe("claude");
    expect(getSiteByName("claude").label).toBe("Claude");
    expect(getSiteByName("claude").homeUrl).toBe("https://claude.ai/");
  });

  test("opens Gemini, Grok, and Perplexity", () => {
    expect(getSiteByName("gemini").homeUrl).toBe("https://gemini.google.com/");
    expect(getSiteByName("gemini").label).toBe("Gemini");
    expect(getSiteByName("grok").homeUrl).toBe("https://grok.com/");
    expect(getSiteByName("grok").label).toBe("Grok");
    expect(getSiteByName("perplexity").homeUrl).toBe(
      "https://www.perplexity.ai/",
    );
    expect(getSiteByName("perplexity").label).toBe("Perplexity");
    expect(getSiteByName("deepseek").homeUrl).toBe(
      "https://chat.deepseek.com/",
    );
    expect(getSiteByName("deepseek").label).toBe("Deepseek");
    expect(getSiteByName("duck").homeUrl).toBe("https://duck.ai/chat");
    expect(getSiteByName("duck").label).toBe("Duck");
    expect(getSiteByName("arena").homeUrl).toBe("https://arena.ai/code/direct");
    expect(getSiteByName("arena").label).toBe("Arena");
  });

  test("rejects a home address that is not one of the sites", () => {
    expect(() => parseSiteId("https://example.com/")).toThrow(
      "No chat site matches https://example.com/.",
    );
  });

  test("rejects a site this slice does not open yet", () => {
    expect(() => getSiteByName("flow")).toThrow(
      "Use chatgpt, claude, gemini, grok, perplexity, deepseek, duck, or arena.",
    );
  });
});

describe("requireChatGptCommand", () => {
  test("lets ChatGPT through and stops Claude", () => {
    expect(() => requireChatGptCommand("Projects", undefined)).not.toThrow();
    expect(() => requireChatGptCommand("Connect", "chatgpt")).not.toThrow();
    expect(() => requireChatGptCommand("Projects", "claude")).toThrow(
      "Projects stays on ChatGPT.",
    );
    expect(() => requireChatGptCommand("Connect", "claude")).toThrow(
      "Connect stays on ChatGPT.",
    );
  });
});
