import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { attachComposerFile } from "./attach-composer-file.ts";

interface ChatPage {
  words: string;
  imageNames: string[];
  labels: string[];
}

const harborPath = join("/tmp", "bridge-harbor.txt");
let chatPage: ChatPage;

// Stands in for the page's document, so the real page function runs here.
function getChatPageNodes(selector: string) {
  let nodeNames = chatPage.labels;
  let nodeAttribute = "aria-label";

  if (selector == "img") {
    nodeNames = chatPage.imageNames;
    nodeAttribute = "alt";
  }

  return nodeNames.map(function createNode(nodeName) {
    return {
      getAttribute(attribute: string) {
        if (attribute == nodeAttribute) {
          return nodeName;
        }

        return null;
      },
    };
  });
}

function createChatTab(onFileSet: () => void): ChromeTab {
  return createIdleTab({
    async setInputFiles() {
      onFileSet();

      return true;
    },
    async evaluate(browserFunction, argument) {
      return (await browserFunction(argument as never)) as never;
    },
  });
}

beforeEach(async () => {
  chatPage = { words: "", imageNames: [], labels: [] };

  vi.stubGlobal("document", {
    body: {
      get textContent() {
        return chatPage.words;
      },
    },
    querySelectorAll: getChatPageNodes,
  });

  await writeFile(harborPath, "harbor\n");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("attachComposerFile", () => {
  test("rejects a file that is not on disk", async () => {
    const page = createIdleTab();

    await expect(
      attachComposerFile(page, ["/tmp/missing-bridge-file.txt"], "Claude"),
    ).rejects.toThrow("Claude file was not found");
  });

  test("rejects a page with no file input", async () => {
    const page = createIdleTab({
      async setInputFiles() {
        return false;
      },
    });

    await expect(
      attachComposerFile(page, [harborPath], "Gemini"),
    ).rejects.toThrow("Gemini file input was not found.");
  });

  test("accepts a file once the page shows its name", async () => {
    const page = createChatTab(function showFileName() {
      chatPage.words = "bridge-harbor.txt";
    });

    await expect(
      attachComposerFile(page, [harborPath], "DeepSeek"),
    ).resolves.toBeUndefined();
  });

  test("accepts a picture that shows its name only as its label", async () => {
    const page = createChatTab(function showPicture() {
      chatPage.imageNames = ["bridge-harbor.txt"];
    });

    await expect(
      attachComposerFile(page, [harborPath], "Claude"),
    ).resolves.toBeUndefined();
  });

  test("waits until the page shows the file name", async () => {
    const page = createChatTab(function showFileNameLater() {
      setTimeout(function showFileName() {
        chatPage.words = "bridge-harbor.txt";
      }, 500);
    });

    await expect(
      attachComposerFile(page, [harborPath], "Gemini"),
    ).resolves.toBeUndefined();
  });

  test("does not take a file name in an old message for the attached file", async () => {
    chatPage.words = "Please read bridge-harbor.txt";
    chatPage.labels = ["Open bridge-harbor.txt"];

    const page = createChatTab(function showNothing() {});

    await expect(
      attachComposerFile(page, [harborPath], "Claude"),
    ).rejects.toThrow("Claude did not show the attached file.");
  });

  test("says the file may already be attached when the page already named it", async () => {
    chatPage.labels = ["Remove bridge-harbor.txt"];

    const page = createChatTab(function replaceSameFile() {
      chatPage.labels = ["Remove bridge-harbor.txt"];
    });

    await expect(
      attachComposerFile(page, [harborPath], "Claude"),
    ).rejects.toThrow("bridge-harbor.txt may already be attached");
  });

  test("accepts a file whose name an old message already says", async () => {
    chatPage.words = "Please read bridge-harbor.txt";

    const page = createChatTab(function showFileName() {
      chatPage.words += " bridge-harbor.txt";
    });

    await expect(
      attachComposerFile(page, [harborPath], "Claude"),
    ).resolves.toBeUndefined();
  });

  test("attaches the same file twice", async () => {
    const page = createChatTab(function showFileName() {
      chatPage.labels.push("Remove bridge-harbor.txt");
    });

    await attachComposerFile(page, [harborPath, harborPath], "Claude");

    expect(chatPage.labels).toHaveLength(2);
  });

  test("attaches a file while an old message talks about a refused file", async () => {
    chatPage.words = "This file type is not supported. File too small.";

    const page = createChatTab(function showFileName() {
      chatPage.words += " bridge-harbor.txt";
    });

    await expect(
      attachComposerFile(page, [harborPath], "Grok"),
    ).resolves.toBeUndefined();
  });

  test("rejects a file type the page says it does not support", async () => {
    const page = createChatTab(function showRefusal() {
      chatPage.words = "bridge-harbor.txt: this file type is not supported";
    });

    await expect(
      attachComposerFile(page, [harborPath], "Duck.ai"),
    ).rejects.toThrow("Duck.ai rejected this file type.");
  });

  test("rejects a file the page says is too small", async () => {
    const page = createChatTab(function showRefusal() {
      chatPage.words = "File too small";
    });

    await expect(
      attachComposerFile(page, [harborPath], "Perplexity"),
    ).rejects.toThrow("Perplexity rejected the file because it is too small.");
  });

  test("attaches two files in order", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bridge-files-"));
    const firstPath = join(directory, "harbor.txt");
    const secondPath = join(directory, "notes.txt");
    const attached: string[][] = [];

    await writeFile(firstPath, "harbor\n");
    await writeFile(secondPath, "notes\n");

    const page = createIdleTab({
      async setInputFiles(_selector, paths) {
        attached.push([...paths]);
        chatPage.words += paths.join(" ");

        return true;
      },
      async evaluate(browserFunction, argument) {
        return (await browserFunction(argument as never)) as never;
      },
    });

    await attachComposerFile(page, [firstPath, secondPath], "Claude");

    expect(attached).toEqual([[firstPath], [secondPath]]);
  });
});
