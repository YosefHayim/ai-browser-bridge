import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  downloadConversationFiles,
  waitForGeneratedImages,
} from "./download-conversation-files.ts";
import { createIdleTab } from "./idle-tab.ts";
import { ScriptedPage } from "./scripted-page.ts";

const conversationMessage = JSON.stringify({
  mapping: {
    "node-1": {
      message: {
        author: { role: "assistant" },
        create_time: 2,
        content: {
          parts: [
            {
              content_type: "image_asset_pointer",
              asset_pointer: "file-service://file-abc",
            },
          ],
        },
      },
    },
  },
});

describe("downloadConversationFiles", () => {
  test("requests the conversation file and saves the bytes", async () => {
    const calls: string[] = [];
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));

    try {
      const saved = await downloadConversationFiles(
        createConversationPage(calls, conversationMessage),
        directory,
        ["image-1"],
      );

      expect(calls).toEqual([
        "/backend-api/conversation/kept",
        "/backend-api/files/download/file-abc?conversation_id=kept&inline=false",
        "https://files.example/file-abc.png",
      ]);
      expect(saved).toEqual([
        { id: "image-1", filePath: join(directory, "image-1.png") },
      ]);
      await expect(readFile(join(directory, "image-1.png"))).resolves.toEqual(
        Buffer.from([1, 2, 3]),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when the attachment is missing", async () => {
    const calls: string[] = [];

    await expect(
      downloadConversationFiles(
        createConversationPage(calls, conversationMessage),
        tmpdir(),
        ["user-image-9"],
      ),
    ).rejects.toThrow("Attachment not found: user-image-9");
    expect(calls).toEqual(["/backend-api/conversation/kept"]);
  });

  test("throws when no conversation is open", async () => {
    await expect(
      downloadConversationFiles(createIdleTab(), tmpdir()),
    ).rejects.toThrow("No ChatGPT conversation is open.");
  });
});

describe("waitForGeneratedImages", () => {
  test("waits until the page shows that many generated images", async () => {
    const page = new ScriptedPage([["one"], ["one", "two"]]);

    await expect(waitForGeneratedImages(page, 2)).resolves.toBeUndefined();
  });

  test("throws when generated images cannot be read", async () => {
    const page = createIdleTab({
      async evaluate() {
        return "missing" as never;
      },
    });

    await expect(waitForGeneratedImages(page, 1)).rejects.toThrow(
      "Could not find generated images on this ChatGPT page.",
    );
  });
});

function createConversationPage(
  calls: string[],
  conversationReply: string,
): ChromeTab {
  return createIdleTab({
    url() {
      return "https://chatgpt.com/c/kept";
    },
    async evaluate(browserFunction, argument) {
      if (browserFunction.name == "sendChatGptHttp") {
        const apiPath = pickApiPath(argument);

        calls.push(apiPath);

        if (apiPath.includes("/files/download/")) {
          return {
            status: 200,
            bodyText: '{"download_url":"https://files.example/file-abc.png"}',
          } as never;
        }

        return { status: 200, bodyText: conversationReply } as never;
      }

      if (browserFunction.name == "fetchConversationFile") {
        calls.push(String(argument));

        return [1, 2, 3] as never;
      }

      return undefined as never;
    },
  });
}

function pickApiPath(argument: unknown): string {
  if (typeof argument != "object" || argument == null) return "";

  const apiPath = Reflect.get(argument, "apiPath");

  if (typeof apiPath != "string") return "";

  return apiPath;
}
