// The background process runs in its own folder, so a relative path that reaches
// it would point somewhere else. Every local path must leave the terminal absolute.

import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { callBackgroundChrome } from "@/background-chrome/send-call.ts";
import { parseCli } from "@/cli/parse-args.ts";
import { runDownload } from "./chat-desk.ts";
import { runDesignCommand } from "./design.ts";
import { runFlowCommand } from "./flow.ts";

vi.mock(import("@/background-chrome/send-call.ts"), async (importOriginal) => {
  const sendCallModule = await importOriginal();

  return { ...sendCallModule, callBackgroundChrome: vi.fn() };
});

const sendCall = vi.mocked(callBackgroundChrome);
const currentFolder = process.cwd();

beforeEach(() => {
  sendCall.mockResolvedValue({ startedProcess: false, unparsedAnswer: [] });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => {
  vi.restoreAllMocks();
  sendCall.mockReset();
});

test("chat images are saved in the folder the user is in", async () => {
  const command = parseCli(["download", "./images", "image-1"]);

  await runDownload(command.flags, command.positionals);

  expect(sendCall.mock.lastCall?.[0]).toHaveProperty("deskWords", [
    "download-files",
    join(currentFolder, "images"),
    "image-1",
  ]);
});

test("images of a named chat are saved in the folder the user is in", async () => {
  const command = parseCli(["download", "images", "--conversation", "chat-1"]);

  await runDownload(command.flags, command.positionals);

  expect(sendCall.mock.lastCall?.[0]).toHaveProperty("deskWords", [
    "download-conversation-files",
    "chat-1",
    join(currentFolder, "images"),
  ]);
});

test("Flow clips are downloaded to the folder the user is in", async () => {
  const command = parseCli(["flow", "download", "clips", "clip-1"]);

  await runFlowCommand(command.flags, command.positionals);

  expect(sendCall.mock.lastCall?.[0]).toHaveProperty("flowWords", [
    "download",
    join(currentFolder, "clips"),
    "clip-1",
  ]);
});

test("a generated Flow clip uses the start image and folder the user named", async () => {
  const command = parseCli([
    "flow",
    "generate",
    "a wave",
    "--file",
    "start.png",
    "--out",
    "clips",
  ]);

  await runFlowCommand(command.flags, command.positionals);

  const sentCall = sendCall.mock.lastCall?.[0];

  expect(sentCall).toHaveProperty("filePaths", [
    join(currentFolder, "start.png"),
  ]);
  expect(sentCall).toHaveProperty(
    "flowDirectory",
    join(currentFolder, "clips"),
  );
});

test("Design files are saved here, and their project paths stay as typed", async () => {
  const command = parseCli([
    "design",
    "download-files",
    "project-1",
    "board",
    "src/a.txt",
  ]);

  await runDesignCommand(command.flags, command.positionals);

  expect(sendCall.mock.lastCall?.[0]).toHaveProperty("designWords", [
    "download-files",
    "project-1",
    join(currentFolder, "board"),
    "src/a.txt",
  ]);
});

test("a Design zip is saved in the folder the user is in", async () => {
  const command = parseCli(["design", "download-zip", "project-1", "board"]);

  await runDesignCommand(command.flags, command.positionals);

  expect(sendCall.mock.lastCall?.[0]).toHaveProperty("designWords", [
    "download-zip",
    "project-1",
    join(currentFolder, "board"),
  ]);
});

test("deleting a file inside a Design project keeps its project path", async () => {
  const command = parseCli([
    "design",
    "delete-files",
    "project-1",
    "src/a.txt",
  ]);

  await runDesignCommand(command.flags, command.positionals);

  expect(sendCall.mock.lastCall?.[0]).toHaveProperty("designWords", [
    "delete-files",
    "project-1",
    "src/a.txt",
  ]);
});
