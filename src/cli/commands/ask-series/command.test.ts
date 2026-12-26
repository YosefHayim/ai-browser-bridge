import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { askSeriesInOrder } from "./ask-in-order.ts";
import { listImageFileNames, pickSavedFilePaths } from "./images.ts";
import {
  isSafeFileLabel,
  loadPromptSeries,
  type PromptSeries,
  type SeriesPrompt,
} from "./load-prompts.ts";
import {
  createBridgeFolderIgnore,
  listRemainingPrompts,
  loadSeriesProgress,
  pickProgressPath,
  type SeriesProgress,
} from "./progress.ts";

const createdFolders: string[] = [];

afterEach(async () => {
  for (const folder of createdFolders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

async function createListFile(listed: unknown): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "ask-series-"));

  createdFolders.push(folder);

  const listPath = join(folder, "series.json");

  await writeFile(listPath, JSON.stringify(listed));

  return listPath;
}

function createSeriesPrompt(label: string): SeriesPrompt {
  return { label, prompt: `draw ${label}`, filePaths: null, imageCount: null };
}

function createEmptyProgress(): SeriesProgress {
  return {
    conversationId: null,
    conversationUrl: null,
    finished: [],
    answerWaitingForImages: null,
    savedImageCount: 0,
    isFiled: false,
  };
}

describe("loadPromptSeries", () => {
  test("reads a bare array of labeled prompts", async () => {
    const listPath = await createListFile([
      { label: "cover", prompt: "draw a cover" },
      { label: "page-1", prompt: "draw page one", images: 2 },
    ]);

    await expect(loadPromptSeries(listPath)).resolves.toEqual({
      project: null,
      intro: null,
      prompts: [
        {
          label: "cover",
          prompt: "draw a cover",
          filePaths: null,
          imageCount: null,
        },
        {
          label: "page-1",
          prompt: "draw page one",
          filePaths: null,
          imageCount: 2,
        },
      ],
    });
  });

  test("reads the project and intro of a series object", async () => {
    const listPath = await createListFile({
      project: "Book art",
      intro: "Use a soft style.",
      prompts: [{ label: "cover", prompt: "draw a cover" }],
    });
    const series = await loadPromptSeries(listPath);

    expect(series.project).toBe("Book art");
    expect(series.intro).toBe("Use a soft style.");
  });

  test("reads a relative file from the folder the user is in", async () => {
    const listPath = await createListFile([
      { label: "cover", prompt: "draw a cover", filePaths: ["sketch.png"] },
    ]);
    const series = await loadPromptSeries(listPath);

    expect(series.prompts[0]?.filePaths).toEqual([
      join(process.cwd(), "sketch.png"),
    ]);
  });

  test("refuses a repeated label", async () => {
    const listPath = await createListFile([
      { label: "cover", prompt: "one" },
      { label: "cover", prompt: "two" },
    ]);

    await expect(loadPromptSeries(listPath)).rejects.toThrow(
      "Ask-series prompt 2 repeats the label cover.",
    );
  });

  test("refuses a label that is not a safe file name", async () => {
    const listPath = await createListFile([
      { label: "../cover", prompt: "one" },
    ]);

    await expect(loadPromptSeries(listPath)).rejects.toThrow(
      "Ask-series prompt 1 needs a label of letters, digits, - or _.",
    );
  });

  test("refuses an empty list", async () => {
    const listPath = await createListFile([]);

    await expect(loadPromptSeries(listPath)).rejects.toThrow(
      "Ask-series needs at least one prompt.",
    );
  });
});

describe("isSafeFileLabel", () => {
  test("allows letters, digits, dash, and underscore only", () => {
    expect(isSafeFileLabel("Page_2-final")).toBe(true);
    expect(isSafeFileLabel("page 2")).toBe(false);
    expect(isSafeFileLabel("page/2")).toBe(false);
    expect(isSafeFileLabel("")).toBe(false);
  });
});

describe("listImageFileNames", () => {
  test("keeps the label for one image and numbers the rest", () => {
    expect(listImageFileNames("cover", ["/out/image-1.webp"])).toEqual([
      "cover.webp",
    ]);
    expect(
      listImageFileNames("cover", [
        "/out/image-1.png",
        "/out/image-2.jpg",
        "/out/image-3.webp",
      ]),
    ).toEqual(["cover.png", "cover-2.jpg", "cover-3.webp"]);
  });
});

describe("pickSavedFilePaths", () => {
  test("orders the saved paths by the requested image ids", () => {
    const unparsedAnswer = [
      { id: "image-2", filePath: "/out/image-2.png" },
      { id: "image-1", filePath: "/out/image-1.webp" },
    ];

    expect(pickSavedFilePaths(unparsedAnswer, ["image-1", "image-2"])).toEqual([
      "/out/image-1.webp",
      "/out/image-2.png",
    ]);
  });

  test("fails when the background process did not save a requested image", () => {
    expect(() => pickSavedFilePaths(null, ["image-1"])).toThrow(
      "ChatGPT did not save image-1.",
    );
  });
});

describe("listRemainingPrompts", () => {
  test("skips the prompts that already finished", () => {
    const series: PromptSeries = {
      project: null,
      intro: null,
      prompts: ["a", "b", "c"].map(createSeriesPrompt),
    };
    const progress = createEmptyProgress();

    progress.finished.push({ label: "a", reply: "done", files: [] });

    const remainingLabels = listRemainingPrompts(series, progress).map(
      function pickLabel(seriesPrompt) {
        return seriesPrompt.label;
      },
    );

    expect(remainingLabels).toEqual(["b", "c"]);
  });
});

describe("loadSeriesProgress", () => {
  test("starts empty when no progress was saved", async () => {
    const listPath = await createListFile([]);
    const progressPath = pickProgressPath(join(listPath, ".."), listPath);

    await expect(loadSeriesProgress(progressPath)).resolves.toEqual(
      createEmptyProgress(),
    );
  });

  test("gives each list its own progress file", () => {
    const firstPath = pickProgressPath("/repo", "/lists/first.json");
    const secondPath = pickProgressPath("/repo", "/lists/second.json");

    expect(firstPath.startsWith("/repo/.bridge/ask-series/")).toBe(true);
    expect(firstPath).not.toBe(secondPath);
  });
});

describe("askSeriesInOrder", () => {
  test("asks in order, adds the intro to the first prompt, and saves each step", async () => {
    const series: PromptSeries = {
      project: null,
      intro: "Use a soft style.",
      prompts: ["a", "b"].map(createSeriesPrompt),
    };
    const progress = createEmptyProgress();
    const sentPrompts: string[] = [];
    let saveCount = 0;

    await askSeriesInOrder(
      series,
      progress,
      async function askPrompt(seriesPrompt, promptText) {
        sentPrompts.push(promptText);

        return {
          reply: `reply ${seriesPrompt.label}`,
          conversationUrl: "https://chatgpt.com/c/one",
          files: [],
        };
      },
      async function saveProgress() {
        saveCount += 1;
      },
    );

    expect(sentPrompts).toEqual(["Use a soft style.\n\ndraw a", "draw b"]);
    expect(progress.finished).toEqual([
      { label: "a", reply: "reply a", files: [] },
      { label: "b", reply: "reply b", files: [] },
    ]);
    expect(saveCount).toBe(2);
  });

  test("stops at the first failure and keeps the finished prompts", async () => {
    const series: PromptSeries = {
      project: null,
      intro: null,
      prompts: ["a", "b", "c"].map(createSeriesPrompt),
    };
    const progress = createEmptyProgress();
    const askedLabels: string[] = [];

    await expect(
      askSeriesInOrder(
        series,
        progress,
        async function askPrompt(seriesPrompt) {
          askedLabels.push(seriesPrompt.label);

          const isFailingPrompt = seriesPrompt.label == "b";

          if (isFailingPrompt) {
            throw new Error("b failed");
          }

          return {
            reply: "ok",
            conversationUrl: "https://chatgpt.com/c/one",
            files: [],
          };
        },
        async function saveProgress() {},
      ),
    ).rejects.toThrow("b failed");

    expect(askedLabels).toEqual(["a", "b"]);
    expect(progress.finished).toEqual([{ label: "a", reply: "ok", files: [] }]);
  });

  test("a resumed run sends no intro and only the remaining prompts", async () => {
    const series: PromptSeries = {
      project: null,
      intro: "Use a soft style.",
      prompts: ["a", "b"].map(createSeriesPrompt),
    };
    const progress = createEmptyProgress();
    const sentPrompts: string[] = [];

    progress.finished.push({ label: "a", reply: "ok", files: [] });

    await askSeriesInOrder(
      series,
      progress,
      async function askPrompt(_seriesPrompt, promptText) {
        sentPrompts.push(promptText);

        return {
          reply: "ok",
          conversationUrl: "https://chatgpt.com/c/one",
          files: [],
        };
      },
      async function saveProgress() {},
    );

    expect(sentPrompts).toEqual(["draw b"]);
  });
});

describe("createBridgeFolderIgnore", () => {
  test("keeps saved replies out of Git", async () => {
    const bridgeFolder = await mkdtemp(join(tmpdir(), "bridge-folder-"));

    createdFolders.push(bridgeFolder);

    await createBridgeFolderIgnore(bridgeFolder);

    expect(await readFile(join(bridgeFolder, ".gitignore"), "utf8")).toBe(
      "*\n",
    );
  });

  test("leaves an ignore file the user already wrote", async () => {
    const bridgeFolder = await mkdtemp(join(tmpdir(), "bridge-folder-"));
    const ignorePath = join(bridgeFolder, ".gitignore");

    createdFolders.push(bridgeFolder);
    await writeFile(ignorePath, "ask-series/\n");

    await createBridgeFolderIgnore(bridgeFolder);

    expect(await readFile(ignorePath, "utf8")).toBe("ask-series/\n");
  });
});
