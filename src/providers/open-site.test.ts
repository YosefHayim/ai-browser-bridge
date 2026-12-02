import { describe, expect, test } from "vitest";
import { openNamedSite, requireChatGptCommand } from "./open-site.ts";

describe("openNamedSite", () => {
  test("keeps ChatGPT when the name is omitted", () => {
    expect(openNamedSite(undefined).id).toBe("chatgpt");
    expect(openNamedSite("chatgpt").id).toBe("chatgpt");
  });

  test("opens Claude when the name is claude", () => {
    expect(openNamedSite("claude").id).toBe("claude");
    expect(openNamedSite("claude").homeUrl).toBe("https://claude.ai/");
  });

  test("opens Gemini, Grok, and Perplexity", () => {
    expect(openNamedSite("gemini").homeUrl).toBe("https://gemini.google.com/");
    expect(openNamedSite("grok").homeUrl).toBe("https://grok.com/");
    expect(openNamedSite("perplexity").homeUrl).toBe(
      "https://www.perplexity.ai/",
    );
    expect(openNamedSite("deepseek").homeUrl).toBe(
      "https://chat.deepseek.com/",
    );
    expect(openNamedSite("duck").homeUrl).toBe("https://duck.ai/chat");
    expect(openNamedSite("arena").homeUrl).toBe("https://arena.ai/code/direct");
  });

  test("rejects a site this slice does not open yet", () => {
    expect(() => openNamedSite("flow")).toThrow(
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
