import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createIdleTab, createPageFramesTab } from "../../browser/idle-tab.ts";
import { parseChatAction, runChatAction } from "./chat-actions.ts";
import {
  detectFileExtension,
  downloadConversationFiles,
  waitForGeneratedImages,
} from "./download-conversation-files.ts";

// Writing is real unless a test makes one write fail.
vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const filesModule = await importOriginal();

  return { ...filesModule, writeFile: vi.fn(filesModule.writeFile) };
});

const namedConversationId = "11111111-2222-4333-8444-555555555555";
const dotPageUrl = "https://chatgpt.com/dots/dot-1";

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

const webpBytes = Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ", "latin1");

describe("detectFileExtension", () => {
  test("names the image type from its first bytes", () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const gifBytes = Buffer.from("GIF89a", "latin1");

    expect(detectFileExtension(pngBytes)).toBe(".png");
    expect(detectFileExtension(jpegBytes)).toBe(".jpg");
    expect(detectFileExtension(webpBytes)).toBe(".webp");
    expect(detectFileExtension(gifBytes)).toBe(".gif");
    expect(detectFileExtension(Buffer.from([1, 2, 3]))).toBe(".bin");
  });
});

describe("downloadConversationFiles", () => {
  test("requests the conversation file and saves the bytes", async () => {
    const calls: string[] = [];
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));

    try {
      const saved = await downloadConversationFiles(
        createConversationPage(calls, conversationMessage),
        { conversationId: "kept", directory, attachmentIds: ["image-1"] },
      );

      expect(calls).toEqual([
        "/backend-api/conversation/kept",
        "/backend-api/files/download/file-abc?conversation_id=kept&inline=false",
        "https://files.example/file-abc.png",
      ]);
      expect(saved).toEqual([
        { id: "image-1", filePath: join(directory, "image-1.webp") },
      ]);
      await expect(readFile(join(directory, "image-1.webp"))).resolves.toEqual(
        webpBytes,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("keeps a picture already in the folder and saves beside it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));

    try {
      await writeFile(
        join(directory, "image-1.webp"),
        "picture of another chat",
      );

      const saved = await downloadConversationFiles(
        createConversationPage([], conversationMessage),
        { conversationId: "kept", directory },
      );

      expect(saved).toEqual([
        { id: "image-1", filePath: join(directory, "image-1-2.webp") },
      ]);
      await expect(
        readFile(join(directory, "image-1.webp"), "utf8"),
      ).resolves.toBe("picture of another chat");
      await expect(
        readFile(join(directory, "image-1-2.webp")),
      ).resolves.toEqual(webpBytes);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("gives two downloads at the same moment their own files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));
    const filesRequest = { conversationId: "kept", directory };

    try {
      await Promise.all([
        downloadConversationFiles(
          createConversationPage([], conversationMessage),
          filesRequest,
        ),
        downloadConversationFiles(
          createConversationPage([], conversationMessage),
          filesRequest,
        ),
      ]);

      const savedNames = await readdir(directory);

      expect(savedNames.sort()).toEqual(["image-1-2.webp", "image-1.webp"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  // ask-series retries the whole download, so a saved first picture would pile up as copies.
  test("saves no picture when a later one cannot be fetched", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));
    const twoImagesMessage = JSON.stringify({
      mapping: {
        "node-1": {
          message: {
            content: {
              parts: [
                {
                  content_type: "image_asset_pointer",
                  asset_pointer: "file-service://file-abc",
                },
                {
                  content_type: "image_asset_pointer",
                  asset_pointer: "file-service://file-def",
                },
              ],
            },
          },
        },
      },
    });
    const calls: string[] = [];
    const page = createConversationPage(calls, twoImagesMessage);
    const failingPage = createIdleTab({
      url: page.url,
      async evaluate(browserFunction, argument) {
        const fetchedCount = calls.filter(function isFileLink(call) {
          return call.startsWith("https://");
        }).length;

        if (
          browserFunction.name == "fetchConversationFile" &&
          fetchedCount == 1
        ) {
          throw new Error("ChatGPT file download failed with HTTP 500");
        }

        return await page.evaluate(browserFunction, argument);
      },
    });

    try {
      await expect(
        downloadConversationFiles(failingPage, {
          conversationId: "kept",
          directory,
        }),
      ).rejects.toThrow("HTTP 500");
      await expect(readdir(directory)).resolves.toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("removes only its own file when writing the picture fails", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));

    try {
      await writeFile(
        join(directory, "image-1.webp"),
        "picture of another chat",
      );
      vi.mocked(writeFile).mockRejectedValueOnce(
        new Error("The disk is full."),
      );

      await expect(
        downloadConversationFiles(
          createConversationPage([], conversationMessage),
          { conversationId: "kept", directory },
        ),
      ).rejects.toThrow("The disk is full.");
      await expect(readdir(directory)).resolves.toEqual(["image-1.webp"]);
      await expect(
        readFile(join(directory, "image-1.webp"), "utf8"),
      ).resolves.toBe("picture of another chat");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when the attachment is missing", async () => {
    const calls: string[] = [];

    await expect(
      downloadConversationFiles(
        createConversationPage(calls, conversationMessage),
        {
          conversationId: "kept",
          directory: tmpdir(),
          attachmentIds: ["user-image-9"],
        },
      ),
    ).rejects.toThrow("Attachment not found: user-image-9");
    expect(calls).toEqual(["/backend-api/conversation/kept"]);
  });
});

describe("download action", () => {
  test("saves the images of a named chat while the tab shows another page", async () => {
    const calls: string[] = [];
    const directory = await mkdtemp(join(tmpdir(), "bridge-chat-files-"));

    try {
      const saved = await runChatAction(
        createConversationPage(calls, conversationMessage, dotPageUrl),
        parseChatAction([
          "download-conversation-files",
          namedConversationId,
          directory,
          "image-1",
        ]),
      );

      expect(calls[0]).toBe(`/backend-api/conversation/${namedConversationId}`);
      expect(saved).toEqual([
        { id: "image-1", filePath: join(directory, "image-1.webp") },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("asks for the conversation when the tab shows none and none is named", async () => {
    const calls: string[] = [];

    await expect(
      runChatAction(
        createConversationPage(calls, conversationMessage, dotPageUrl),
        parseChatAction(["download-files", tmpdir()]),
      ),
    ).rejects.toThrow("Open a conversation or pass its id.");
    expect(calls).toEqual([]);
  });
});

describe("waitForGeneratedImages", () => {
  test("waits until the page shows that many generated images", async () => {
    const page = createPageFramesTab([["one"], ["one", "two"]]);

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
  pageUrl = "https://chatgpt.com/c/kept",
): ChromeTab {
  return createIdleTab({
    url() {
      return pageUrl;
    },
    async evaluate(browserFunction, argument) {
      // An empty sidebar: a chat id is used as typed.
      if (browserFunction.name == "getConversationLinks") {
        return [] as never;
      }

      if (browserFunction.name == "sendChatGptAttempt") {
        const apiPath = readApiPath(argument);

        calls.push(apiPath);

        if (apiPath.includes("/files/download/")) {
          return {
            kind: "answered",
            http: {
              status: 200,
              bodyText: '{"download_url":"https://files.example/file-abc.png"}',
            },
          } as never;
        }

        return {
          kind: "answered",
          http: { status: 200, bodyText: conversationReply },
        } as never;
      }

      if (browserFunction.name == "fetchConversationFile") {
        calls.push(String(argument));

        return [...webpBytes] as never;
      }

      return undefined as never;
    },
  });
}

function readApiPath(argument: unknown): string {
  if (typeof argument != "object" || argument == null) {
    return "";
  }

  const apiPath = Reflect.get(argument, "apiPath");

  if (typeof apiPath != "string") {
    return "";
  }

  return apiPath;
}
