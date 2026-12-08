import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { DotMessage } from "@/providers/chatgpt/dot-thread.ts";
import { askDotOnPage, waitForDotPageId } from "./ask-dot.ts";

const fastTiming = { quietMilliseconds: 30, pollMilliseconds: 5 };

function createDotMessage(
  isOurs: boolean,
  text: string,
  choices: string[] = [],
): DotMessage {
  return { isOurs, text, choices };
}

// A Dot page that shows the earlier thread, then each later step once the prompt is sent.
function createDotPage(
  earlierMessages: DotMessage[],
  laterMessages: DotMessage[],
) {
  let hasSent = false;
  const page = createIdleTab({
    async fill() {
      return true;
    },
    async clickFirst() {
      hasSent = true;

      return true;
    },
    url() {
      return "https://chatgpt.com/dots/abc";
    },
    async evaluate(browserFunction) {
      if (browserFunction.name == "getDotMessages") {
        if (hasSent) return [...earlierMessages, ...laterMessages] as never;

        return earlierMessages as never;
      }

      if (browserFunction.name == "isDotWorking") return false as never;

      return undefined as never;
    },
  });

  return page;
}

describe("askDotOnPage", () => {
  test("returns the full answer past the checking bubble, with its chips", async () => {
    const page = createDotPage(
      [createDotMessage(false, "Dot posted this on its own.")],
      [
        createDotMessage(true, "Is the invoice paid?"),
        createDotMessage(false, "Checking…"),
        createDotMessage(false, "Yes, it was paid.", ["Thanks", "Show it"]),
      ],
    );

    const reply = await askDotOnPage(
      page,
      { prompt: "Is the invoice paid?" },
      fastTiming,
    );

    expect(reply.reply).toBe("Yes, it was paid.");
    expect(reply.choices).toEqual(["Thanks", "Show it"]);
  });

  test("refuses an answer when our prompt never showed on the page", async () => {
    const page = createDotPage(
      [createDotMessage(false, "Dot posted this on its own.")],
      [createDotMessage(false, "Another post by Dot.")],
    );

    await expect(
      askDotOnPage(
        page,
        { prompt: "Is the invoice paid?", timeoutMs: 100 },
        fastTiming,
      ),
    ).rejects.toThrow("Dot did not finish answering within 0 seconds.");
  });

  test("does not take an older identical prompt as ours", async () => {
    const page = createDotPage(
      [
        createDotMessage(true, "Is the invoice paid?"),
        createDotMessage(false, "Old answer."),
      ],
      [],
    );

    await expect(
      askDotOnPage(
        page,
        { prompt: "Is the invoice paid?", timeoutMs: 100 },
        fastTiming,
      ),
    ).rejects.toThrow("Dot did not finish answering within 0 seconds.");
  });
});

describe("waitForDotPageId", () => {
  test("says the account has no Dot when the sidebar shows none", async () => {
    const page = createIdleTab({
      url() {
        return "https://chatgpt.com/";
      },
      async count() {
        return 1;
      },
      async evaluate() {
        return "" as never;
      },
    });

    await expect(waitForDotPageId(page, 30)).rejects.toThrow(
      "This ChatGPT account has no Dot.",
    );
  });

  test("returns the id from the sidebar", async () => {
    const page = createIdleTab({
      async evaluate() {
        return "abc~def" as never;
      },
    });

    await expect(waitForDotPageId(page, 30)).resolves.toBe("abc~def");
  });
});
