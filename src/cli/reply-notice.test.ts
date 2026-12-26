// Checks the targets bridge wait tells about a finished reply, and what each one gets.

import {
  access,
  chmod,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CliOptionValues } from "./parse-args.ts";
import {
  readReplyNoticeTargets,
  requireAnswerPath,
  requireOnDoneProgram,
  requireWebhookUrl,
  sendReplyNotices,
} from "./reply-notice.ts";

const chatId = "6a1f0c3e-1b2c-4d5e-8f90-123456789abc";
const isWindows = process.platform == "win32";

function createWaitFlags(overrides: Partial<CliOptionValues>): CliOptionValues {
  return { asJson: false, startNew: false, ...overrides };
}

let testFolder: string;
// Programs a test started; each is killed after the test, even one that failed.
let startedProgramIds: number[] = [];

beforeEach(async () => {
  testFolder = await mkdtemp(join(tmpdir(), "bridge-notice-"));
});

afterEach(async () => {
  for (const programId of startedProgramIds) {
    stopLeftoverProgram(programId);
  }

  startedProgramIds = [];
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(testFolder, { recursive: true, force: true });
});

describe("requireWebhookUrl", () => {
  test("takes https anywhere and http only on this computer", () => {
    expect(
      requireWebhookUrl("https://hooks.example.com/t/abc?key=1").href,
    ).toBe("https://hooks.example.com/t/abc?key=1");
    expect(requireWebhookUrl("http://localhost:8080/done").host).toBe(
      "localhost:8080",
    );
    expect(requireWebhookUrl("http://127.0.0.1/done").hostname).toBe(
      "127.0.0.1",
    );
    expect(() => requireWebhookUrl("http://hooks.example.com/done")).toThrow(
      "--webhook needs an https address. http works only for localhost.",
    );
    expect(() => requireWebhookUrl("ftp://hooks.example.com/done")).toThrow(
      "--webhook needs an https address.",
    );
  });

  test("refuses a sign-in, a # part, or an address it cannot read", () => {
    expect(() =>
      requireWebhookUrl("https://me:secret@hooks.example.com/"),
    ).toThrow(
      "Put the webhook's secret in its path or query, not as a name and password.",
    );
    expect(() => requireWebhookUrl("https://hooks.example.com/#token")).toThrow(
      "A webhook address cannot have a # part.",
    );
    expect(() => requireWebhookUrl("https://hooks.example.com/#")).toThrow(
      "A webhook address cannot have a # part.",
    );
    expect(() => requireWebhookUrl("hooks.example.com/done")).toThrow(
      "Pass a whole https address to --webhook.",
    );
  });
});

describe("requireAnswerPath", () => {
  test("takes a file in a folder it can write to", async () => {
    const answerPath = join(testFolder, "answer.md");

    await expect(requireAnswerPath(answerPath)).resolves.toBe(answerPath);
  });

  test("refuses a file in a folder that does not exist", async () => {
    const answerPath = join(testFolder, "missing", "answer.md");

    await expect(requireAnswerPath(answerPath)).rejects.toThrow(
      `--out cannot write to the folder of ${answerPath}.`,
    );
  });
});

describe("requireOnDoneProgram", () => {
  test("keeps a bare program name for PATH and refuses an empty one", async () => {
    await expect(requireOnDoneProgram("  notify-send ")).resolves.toBe(
      "notify-send",
    );
    await expect(requireOnDoneProgram("   ")).rejects.toThrow(
      "Pass a program to --on-done.",
    );
  });

  test("refuses a program path that does not exist", async () => {
    const programPath = join(testFolder, "missing.sh");

    await expect(requireOnDoneProgram(programPath)).rejects.toThrow(
      `--on-done cannot run ${programPath}.`,
    );
  });

  test.skipIf(isWindows)("takes a program path that can run", async () => {
    const programPath = join(testFolder, "notify.sh");

    await writeFile(programPath, "#!/bin/sh\n");
    await chmod(programPath, 0o700);

    await expect(requireOnDoneProgram(programPath)).resolves.toBe(programPath);
  });

  test.skipIf(isWindows)("refuses a file that cannot run", async () => {
    const programPath = join(testFolder, "notes.txt");

    await writeFile(programPath, "not a program");
    await chmod(programPath, 0o600);

    await expect(requireOnDoneProgram(programPath)).rejects.toThrow(
      `--on-done cannot run ${programPath}.`,
    );
  });
});

describe("readReplyNoticeTargets", () => {
  test("refuses --webhook-answer without a webhook", async () => {
    vi.stubEnv("BRIDGE_WEBHOOK_URL", "");

    await expect(
      readReplyNoticeTargets(createWaitFlags({ webhookAnswer: true })),
    ).rejects.toThrow("--webhook-answer needs --webhook.");
  });

  test("uses BRIDGE_WEBHOOK_URL when no --webhook is given", async () => {
    vi.stubEnv("BRIDGE_WEBHOOK_URL", "https://hooks.example.com/from-setting");

    const noticeTargets = await readReplyNoticeTargets(createWaitFlags({}));

    expect(noticeTargets.webhookUrl?.href).toBe(
      "https://hooks.example.com/from-setting",
    );
    expect(noticeTargets.sendsAnswerToWebhook).toBe(false);
  });

  test("prefers --webhook over BRIDGE_WEBHOOK_URL and checks it the same way", async () => {
    vi.stubEnv("BRIDGE_WEBHOOK_URL", "https://hooks.example.com/from-setting");

    const noticeTargets = await readReplyNoticeTargets(
      createWaitFlags({ webhook: "https://hooks.example.com/typed" }),
    );

    expect(noticeTargets.webhookUrl?.href).toBe(
      "https://hooks.example.com/typed",
    );
    await expect(
      readReplyNoticeTargets(
        createWaitFlags({ webhook: "http://hooks.example.com/typed" }),
      ),
    ).rejects.toThrow("--webhook needs an https address.");
  });
});

// A local server that records each notice it gets. A request to /moved is
// sent on to /landed, so a test can prove the redirect was never followed.
interface NoticeServer {
  server: Server;
  origin: string;
  receivedNotices: unknown[];
  landedPaths: string[];
}

async function startNoticeServer(): Promise<NoticeServer> {
  const receivedNotices: unknown[] = [];
  const landedPaths: string[] = [];
  const server = createServer(async function recordNotice(request, reply) {
    let noticeWording = "";

    for await (const chunk of request) {
      noticeWording += String(chunk);
    }

    const requestPath = new URL(request.url ?? "/", "http://127.0.0.1")
      .pathname;
    const isMovedPath = requestPath == "/moved";

    if (isMovedPath) {
      reply.writeHead(307, { location: "/landed" });
      reply.end();
      return;
    }

    landedPaths.push(request.url ?? "");
    receivedNotices.push(JSON.parse(noticeWording));
    reply.writeHead(204);
    reply.end();
  });

  server.listen(0, "127.0.0.1");
  await new Promise<void>(function waitForListening(markListening) {
    server.once("listening", markListening);
  });

  const { port } = server.address() as AddressInfo;

  return {
    server,
    origin: `http://127.0.0.1:${port}`,
    receivedNotices,
    landedPaths,
  };
}

describe("sendReplyNotices", () => {
  let noticeServer: NoticeServer;

  beforeEach(async () => {
    noticeServer = await startNoticeServer();
  });

  afterEach(async () => {
    noticeServer.server.close();
  });

  test("posts the conversation and status, and the answer only when asked", async () => {
    const finishedReply = {
      conversation: chatId,
      status: "done" as const,
      answer: "All set.",
      answerPath: "/notes/answer.md",
    };

    await sendReplyNotices(
      {
        webhookUrl: new URL(`${noticeServer.origin}/plain`),
        sendsAnswerToWebhook: false,
      },
      finishedReply,
    );
    await sendReplyNotices(
      {
        webhookUrl: new URL(`${noticeServer.origin}/with-answer`),
        sendsAnswerToWebhook: true,
      },
      finishedReply,
    );

    expect(noticeServer.receivedNotices).toEqual([
      { conversation: chatId, status: "done", answerPath: "/notes/answer.md" },
      {
        conversation: chatId,
        status: "done",
        answerPath: "/notes/answer.md",
        answer: "All set.",
      },
    ]);
  });

  test("never follows a redirect, and warns with the origin only", async () => {
    const warnings = vi.spyOn(console, "error").mockImplementation(() => {});

    await sendReplyNotices(
      {
        webhookUrl: new URL(`${noticeServer.origin}/moved?key=secret`),
        sendsAnswerToWebhook: true,
      },
      { conversation: chatId, status: "done", answer: "All set." },
    );

    expect(noticeServer.landedPaths).toEqual([]);
    expect(warnings).toHaveBeenCalledTimes(1);

    const warning = String(warnings.mock.calls[0]?.[0]);

    expect(warning).toContain(
      `Could not reach the webhook at ${noticeServer.origin}`,
    );
    expect(warning).not.toContain("secret");
  });

  test.skipIf(isWindows)(
    "runs --on-done with the reply facts and without the webhook address",
    async () => {
      const programPath = join(testFolder, "notify.sh");
      const seenPath = join(testFolder, "seen.txt");

      await writeFile(
        programPath,
        `#!/bin/sh\nprintf '%s|%s|%s|%s' "$BRIDGE_CONVERSATION" "$BRIDGE_STATUS" "$BRIDGE_ANSWER_PATH" "$BRIDGE_WEBHOOK_URL" > '${seenPath}'\n`,
      );
      await chmod(programPath, 0o700);
      vi.stubEnv("BRIDGE_WEBHOOK_URL", "https://hooks.example.com/secret");

      await sendReplyNotices(
        { onDoneProgram: programPath, sendsAnswerToWebhook: false },
        {
          conversation: chatId,
          status: "failed",
          answerPath: "/notes/answer.md",
        },
      );

      await expect(readFile(seenPath, "utf8")).resolves.toBe(
        `${chatId}|failed|/notes/answer.md|`,
      );
    },
  );

  test.skipIf(isWindows)(
    "kills an --on-done program that ignores SIGTERM after a short grace",
    async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const warnings = vi.spyOn(console, "error").mockImplementation(() => {});
      const programPath = join(testFolder, "stubborn.sh");
      const startedPath = join(testFolder, "started");

      await writeFile(
        programPath,
        `#!/bin/sh\ntrap '' TERM\necho $$ > '${startedPath}'\nwhile true; do sleep 1; done\n`,
      );
      await chmod(programPath, 0o700);

      const noticesSent = sendReplyNotices(
        { onDoneProgram: programPath, sendsAnswerToWebhook: false },
        { conversation: chatId, status: "done" },
      );

      await waitForFile(startedPath);

      startedProgramIds.push(Number(await readFile(startedPath, "utf8")));

      // SIGTERM at five minutes is ignored; SIGKILL follows the grace.
      vi.advanceTimersByTime(300_000);
      vi.advanceTimersByTime(5_000);

      await noticesSent;

      expect(String(warnings.mock.calls[0]?.[0])).toContain(
        "was stopped by SIGKILL",
      );
    },
  );

  test("warns and carries on when --on-done cannot start", async () => {
    const warnings = vi.spyOn(console, "error").mockImplementation(() => {});

    await sendReplyNotices(
      {
        onDoneProgram: join(testFolder, "missing.sh"),
        webhookUrl: new URL(`${noticeServer.origin}/after`),
        sendsAnswerToWebhook: false,
      },
      { conversation: chatId, status: "timeout" },
    );

    expect(String(warnings.mock.calls[0]?.[0])).toContain(
      "--on-done could not run",
    );
    expect(noticeServer.receivedNotices).toEqual([
      { conversation: chatId, status: "timeout" },
    ]);
  });
});

// Real time still runs while timers are fake, so the program can start.
async function waitForFile(filePath: string): Promise<void> {
  const giveUpAt = Date.now() + 10_000;

  while (Date.now() < giveUpAt) {
    try {
      await access(filePath);

      const hasContent = (await readFile(filePath, "utf8")).trim().length > 0;

      if (hasContent) {
        return;
      }

      throw new Error("The file is still empty.");
    } catch {
      await new Promise(function nextTurn(markTurn) {
        setImmediate(markTurn);
      });
    }
  }

  throw new Error(`${filePath} never appeared.`);
}

// A failing run must not leave the test program running on this computer.
function stopLeftoverProgram(programId: number): void {
  try {
    process.kill(programId, "SIGKILL");
  } catch {
    // The program has already ended, which is the expected case.
  }
}
