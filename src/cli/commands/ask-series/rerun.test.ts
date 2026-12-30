// Runs the whole ask-series command, with only the browser faked.
// ChatGPT draws a picture for every prompt it gets, so sending one twice costs the user.

import {
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { BackgroundChromeRequest } from "@/background-chrome/call.ts";
import {
  askBackgroundChrome,
  callBackgroundChrome,
} from "@/background-chrome/send-call.ts";
import { parseCli } from "@/cli/parse-args.ts";
import { runAskSeries } from "./command.ts";
import { getProgressPath } from "./progress.ts";

vi.mock(import("@/background-chrome/send-call.ts"), async (importOriginal) => {
  const sendCallModule = await importOriginal();

  return {
    ...sendCallModule,
    askBackgroundChrome: vi.fn(),
    callBackgroundChrome: vi.fn(),
  };
});

vi.mock(
  import("@/background-chrome/start-process.ts"),
  async (importOriginal) => {
    const startProcessModule = await importOriginal();

    return { ...startProcessModule, startBackgroundChromeIfClosed: vi.fn() };
  },
);

// The command waits up to a minute for an image. Each pause moves the clock at once.
vi.mock(import("node:timers/promises"), async (importOriginal) => {
  const timersModule = await importOriginal();

  return {
    ...timersModule,
    setTimeout: vi.fn(async (milliseconds?: number) => {
      vi.setSystemTime(Date.now() + (milliseconds ?? 0));
    }) as typeof timersModule.setTimeout,
  };
});

describe("an ask-series that saves images", () => {
  let userFolder = "";
  let sentPrompts: string[] = [];
  let isImageSavingBroken = false;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "log").mockImplementation(() => {});

    userFolder = await mkdtemp(join(tmpdir(), "ask-series-rerun-"));
    sentPrompts = [];
    isImageSavingBroken = false;

    vi.mocked(askBackgroundChrome).mockImplementation(async (ask) => {
      sentPrompts.push(ask.prompt);

      return {
        startedProcess: false,
        reply: {
          provider: "chatgpt",
          reply: `answer to ${ask.prompt}`,
          conversationUrl: "https://chatgpt.com/c/book",
        },
      };
    });
    vi.mocked(callBackgroundChrome).mockImplementation(async (call) => {
      if (isImageSavingBroken) {
        throw new Error("ChatGPT files returned HTTP 500.");
      }

      return {
        startedProcess: false,
        unparsedAnswer: await saveFakeImages(call),
      };
    });

    await writeFile(
      join(userFolder, "book.json"),
      JSON.stringify([
        { label: "cover", prompt: "draw the cover" },
        { label: "page-1", prompt: "draw page one" },
      ]),
    );
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await rm(userFolder, { recursive: true, force: true });
  });

  async function saveFakeImages(call: BackgroundChromeRequest) {
    if (call.kind != "desk") {
      throw new Error("The command asked for something other than images.");
    }

    const [, , imageFolder, ...imageIds] = call.deskWords;

    if (imageFolder == null) {
      throw new Error("The command named no folder for its images.");
    }

    await mkdir(imageFolder, { recursive: true });

    const savedFiles: { id: string; filePath: string }[] = [];

    for (const imageId of imageIds) {
      const filePath = join(imageFolder, `${imageId}.png`);

      await writeFile(filePath, imageId);
      savedFiles.push({ id: imageId, filePath });
    }

    return savedFiles;
  }

  async function runBookSeries(
    imageFolder = join(userFolder, "images"),
    extraFlags: readonly string[] = [],
  ): Promise<void> {
    const command = parseCli([
      "ask-series",
      join(userFolder, "book.json"),
      "--repo",
      userFolder,
      "--image",
      "--out",
      imageFolder,
      ...extraFlags,
    ]);

    await runAskSeries(command.flags, command.positionals);
  }

  test("sends every prompt only once and saves the missing image", async () => {
    isImageSavingBroken = true;

    await expect(runBookSeries()).rejects.toThrow("HTTP 500");

    isImageSavingBroken = false;

    await runBookSeries();

    expect(sentPrompts).toEqual(["draw the cover", "draw page one"]);

    const imageFolder = join(userFolder, "images");

    expect(await readdir(imageFolder)).toEqual(["cover.png", "page-1.png"]);
    expect(await readFile(join(imageFolder, "cover.png"), "utf8")).toBe(
      "image-1",
    );
    expect(await readFile(join(imageFolder, "page-1.png"), "utf8")).toBe(
      "image-2",
    );
  });

  test("starts the whole list over with --new", async () => {
    const imageFolder = join(userFolder, "images");

    await runBookSeries();
    await runBookSeries(imageFolder, ["--new"]);

    expect(sentPrompts).toEqual([
      "draw the cover",
      "draw page one",
      "draw the cover",
      "draw page one",
    ]);
  });

  test("keeps the earlier pictures when the list is drawn again", async () => {
    const imageFolder = join(userFolder, "images");

    await runBookSeries();
    await writeFile(join(imageFolder, "cover.png"), "picture of the first run");
    await runBookSeries(imageFolder, ["--new"]);

    expect(await readdir(imageFolder)).toEqual([
      "cover-2.png",
      "cover.png",
      "page-1-2.png",
      "page-1.png",
    ]);
    expect(await readFile(join(imageFolder, "cover.png"), "utf8")).toBe(
      "picture of the first run",
    );
    expect(await readFile(join(imageFolder, "cover-2.png"), "utf8")).toBe(
      "image-1",
    );
  });

  test("keeps a picture whose label is the name it was downloaded as", async () => {
    await writeFile(
      join(userFolder, "book.json"),
      JSON.stringify([{ label: "image-1", prompt: "draw the cover" }]),
    );
    await runBookSeries();

    expect(await readdir(join(userFolder, "images"))).toEqual(["image-1.png"]);
  });

  test("leaves no empty picture when naming it fails", async () => {
    const imageFolder = join(userFolder, "images");

    await mkdir(imageFolder);
    vi.mocked(callBackgroundChrome).mockImplementation(async () => {
      // The download is reported, but no file is there to rename.
      const missingPath = join(imageFolder, "image-1.png");

      return {
        startedProcess: false,
        unparsedAnswer: [{ id: "image-1", filePath: missingPath }],
      };
    });

    await expect(runBookSeries()).rejects.toThrow("its images were not saved");
    expect(await readdir(imageFolder)).toEqual([]);
  });

  test("never writes over saved progress, so a stop halfway keeps it", async () => {
    const progressPath = getProgressPath(
      userFolder,
      join(userFolder, "book.json"),
    );
    const earlierProgressPath = join(userFolder, "earlier-progress.json");

    isImageSavingBroken = true;

    await expect(runBookSeries()).rejects.toThrow("HTTP 500");

    const earlierProgress = await readFile(progressPath, "utf8");

    // A second name for the same file shows whether the next save writes into it.
    await link(progressPath, earlierProgressPath);
    isImageSavingBroken = false;
    await runBookSeries();

    expect(await readFile(earlierProgressPath, "utf8")).toBe(earlierProgress);
  });

  test("lets only its owner read the saved replies", async () => {
    const progressPath = getProgressPath(
      userFolder,
      join(userFolder, "book.json"),
    );

    await runBookSeries();

    const isWindows = process.platform == "win32";

    if (isWindows == false) {
      expect((await stat(progressPath)).mode & 0o777).toBe(0o600);
    }
  });

  test("keeps the saved progress when --new is refused next to --conversation", async () => {
    const imageFolder = join(userFolder, "images");
    const progressPath = getProgressPath(
      userFolder,
      join(userFolder, "book.json"),
    );

    await runBookSeries();

    const savedProgress = await readFile(progressPath, "utf8");

    await expect(
      runBookSeries(imageFolder, ["--new", "--conversation", "book"]),
    ).rejects.toThrow("Pass either --new or --conversation.");
    expect(await readFile(progressPath, "utf8")).toBe(savedProgress);
  });

  test("has saved the answer on disk before it asks for the images", async () => {
    const progressPath = getProgressPath(
      userFolder,
      join(userFolder, "book.json"),
    );
    const savedAnswers: string[] = [];

    vi.mocked(callBackgroundChrome).mockImplementation(async (call) => {
      const savedProgress = JSON.parse(await readFile(progressPath, "utf8"));

      savedAnswers.push(savedProgress.answerWaitingForImages?.reply);

      return {
        startedProcess: false,
        unparsedAnswer: await saveFakeImages(call),
      };
    });

    await runBookSeries();

    expect(savedAnswers).toEqual([
      "answer to draw the cover",
      "answer to draw page one",
    ]);
  });

  test("tells the user that the answer is kept and how to go on", async () => {
    isImageSavingBroken = true;

    await expect(runBookSeries()).rejects.toThrow(
      'The answer to "cover" is kept, but its images were not saved',
    );
    await expect(runBookSeries()).rejects.toThrow(
      "Run it again without --new to save only the images",
    );
    expect(sentPrompts).toEqual(["draw the cover"]);
  });

  test("stops when the list changed before the missing images were saved", async () => {
    isImageSavingBroken = true;

    await expect(runBookSeries()).rejects.toThrow("HTTP 500");

    isImageSavingBroken = false;

    await writeFile(
      join(userFolder, "book.json"),
      JSON.stringify([
        { label: "title", prompt: "draw the title" },
        { label: "cover", prompt: "draw the cover" },
      ]),
    );

    await expect(runBookSeries()).rejects.toThrow(
      'The images of "cover" are not saved yet, so it must stay the next prompt in the list.',
    );
    expect(sentPrompts).toEqual(["draw the cover"]);
  });

  test("goes on when the user says the answer has no images", async () => {
    isImageSavingBroken = true;

    await expect(runBookSeries()).rejects.toThrow("HTTP 500");

    isImageSavingBroken = false;

    await writeFile(
      join(userFolder, "book.json"),
      JSON.stringify([
        { label: "cover", prompt: "draw the cover", images: 0 },
        { label: "page-1", prompt: "draw page one" },
      ]),
    );
    await runBookSeries();

    expect(sentPrompts).toEqual(["draw the cover", "draw page one"]);
    expect(await readdir(join(userFolder, "images"))).toEqual(["page-1.png"]);
  });

  test("saves the images in the folder the user is in", async () => {
    const imageFolder = join(userFolder, "images");

    await runBookSeries(relative(process.cwd(), imageFolder));

    const imageCalls = vi.mocked(callBackgroundChrome).mock.calls;

    expect(imageCalls[0]?.[0]).toHaveProperty("deskWords", [
      "download-conversation-files",
      "book",
      imageFolder,
      "image-1",
    ]);
  });

  test("sends nothing when the saved progress cannot be read", async () => {
    const progressPath = getProgressPath(
      userFolder,
      join(userFolder, "book.json"),
    );

    // A folder in the file's place cannot be read on any system.
    await mkdir(progressPath, { recursive: true });

    await expect(runBookSeries()).rejects.toThrow(
      "Ask-series progress could not be read, so nothing was sent.",
    );
    expect(sentPrompts).toEqual([]);
  });

  test("continues a list whose progress an older version saved", async () => {
    const progressPath = getProgressPath(
      userFolder,
      join(userFolder, "book.json"),
    );

    await mkdir(join(userFolder, ".bridge", "ask-series"), { recursive: true });
    await writeFile(
      progressPath,
      JSON.stringify({
        conversationId: "book",
        conversationUrl: "https://chatgpt.com/c/book",
        finished: [{ label: "cover", reply: "done", files: [] }],
        savedImageCount: 1,
        isFiled: false,
      }),
    );

    await runBookSeries();

    expect(sentPrompts).toEqual(["draw page one"]);
  });
});
