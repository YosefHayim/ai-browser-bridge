// Checks that a Dot task ends only when Dot is done, from the page's own
// websocket and room list. The page, the frames and the clock are scripted in
// scripted-dot-world.ts. The done rule, the room reads and the live status
// listener are the real code.

import { describe, expect, test } from "vitest";
import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import { createIdleTab } from "@/browser/idle-tab.ts";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { createAnswer } from "@/chat/dot/answer.ts";
import { waitUntilDotIdle } from "@/chat/dot/idle.ts";
import {
  type DotTaskSteps,
  defaultDotTaskTimeoutMilliseconds,
  runDotTask,
  sendNotConfirmedError,
  watchDotTask,
} from "@/chat/dot/run-task.ts";
import {
  closeDotSession,
  openDotSession,
  waitForDotPageId,
} from "@/chat/dot/session.ts";
import { findTurnEnding } from "@/chat/dot/turn-end.ts";
import { isDotSignedOutError } from "@/providers/chatgpt/dot-room.ts";
import {
  createAttachingFrame,
  createLiveErrorFrame,
} from "@/providers/chatgpt/dot-test-frames.ts";
import {
  ScriptedDotWorld,
  SteppedDotClock,
  testStartTime,
} from "./scripted-dot-world.ts";

const prompt = "Check whether the invoice was paid.";
const minuteMilliseconds = 60_000;

interface RecordedSteps extends DotTaskSteps {
  calls: string[];
}

function createRecordedSteps(world: ScriptedDotWorld): RecordedSteps {
  const calls: string[] = [];

  return {
    calls,
    async beforeSend() {
      calls.push(`beforeSend after ${world.clickTimes.length} clicks`);
    },
    async afterOurMessage(ourMessageId) {
      calls.push(`afterOurMessage ${ourMessageId}`);
    },
  };
}

// Dot posted on its own earlier, and its last turn is over.
function createIdleWorld(): ScriptedDotWorld {
  const world = new ScriptedDotWorld();

  world.addDotMessage("Dot posted this on its own.", testStartTime - 3_600_000);
  world.sendCompleted();

  return world;
}

async function runTask(world: ScriptedDotWorld, timeoutMs?: number) {
  const session = world.createSession();
  const steps = createRecordedSteps(world);
  const ending = await runDotTask(session, prompt, steps, {
    clock: world.clock,
    timeoutMs: timeoutMs ?? defaultDotTaskTimeoutMilliseconds,
  });

  return { ending, steps, session };
}

function expectDone(ending: { kind: string }): asserts ending is {
  kind: "done";
  answer: ReturnType<typeof createAnswer>;
} {
  expect(ending.kind).toBe("done");
}

describe("runDotTask", () => {
  test("returns every Dot message after ours once Dot is done, not the first bubble", async () => {
    const world = createIdleWorld();

    world.onSend = function playDotWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      page.keepSocketAlive(6 * minuteMilliseconds);
      page.after(5 * minuteMilliseconds, () =>
        page.addDotMessage("The invoice was paid on Monday.", undefined, {
          option_picker: { options: ["Thanks", "Show it"] },
        }),
      );
      page.after(5 * minuteMilliseconds + 40_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe(
      "On it.\n\nThe invoice was paid on Monday.",
    );
    expect(ending.answer.choices).toEqual(["Thanks", "Show it"]);
    expect(ending.answer.wasCut).toBe(false);
    expect(ending.answer.pageUrl).toBe("https://chatgpt.com/dots/dot-test-id");
  });

  test("keeps the Dot post that comes before Dot's status turns to in progress", async () => {
    // Our message shows, the old "completed" is sent again, "On it." arrives,
    // and only then Dot's turn starts. The old "completed" must not end the task.
    const world = createIdleWorld();

    world.onSend = function playTimeline(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.sendCompleted());
      page.after(2_000, () => page.addDotMessage("On it."));
      page.after(3_000, () => page.sendInProgress());
      page.keepSocketAlive(3 * minuteMilliseconds);
      page.after(100_000, () => page.addDotMessage("The full answer."));
      page.after(140_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("On it.\n\nThe full answer.");
  });

  test("does not take a completed status heard before our message as the end", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(5_000, () => page.addDotMessage("Working on it."));
      page.after(6_000, () => page.sendInProgress());
      page.keepSocketAlive(3 * minuteMilliseconds);
      page.after(120_000, () => page.addDotMessage("Done."));
      page.after(130_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(world.clock.now()).toBeGreaterThanOrEqual(testStartTime + 130_000);
  });

  test("reads the room again when the last bubble is missing from the first read", async () => {
    const world = createIdleWorld();
    let hasCompleted = false;
    let hasServedFirstReadAfterCompleted = false;

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      page.keepSocketAlive(2 * minuteMilliseconds);
      page.after(60_000, () => {
        hasCompleted = true;
        page.sendCompleted();
      });
    };
    // The status frame comes before the last bubble reaches the message list.
    world.beforeListCall = function holdBackLastBubble() {
      if (hasCompleted == false) {
        return;
      }

      if (hasServedFirstReadAfterCompleted) {
        return;
      }

      hasServedFirstReadAfterCompleted = true;
      world.after(1_000, () => world.addDotMessage("The last bubble."));
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("On it.\n\nThe last bubble.");
  });

  test("pages back through the room when more than one page of Dot messages follows ours", async () => {
    const world = createIdleWorld();

    world.onSend = function playLongWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(500, function postFortyParts() {
        for (let part = 1; part <= 40; part += 1) {
          page.addDotMessage(`Part ${part}`);
        }
      });
      page.after(1_000, () => page.sendInProgress());
      page.keepSocketAlive(minuteMilliseconds);
      page.after(30_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.messageIds).toHaveLength(40);
    expect(ending.answer.words.startsWith("Part 1\n\nPart 2")).toBe(true);
    expect(ending.answer.words.endsWith("Part 40")).toBe(true);
  });

  test("takes our new message by its id when the same prompt was sent before", async () => {
    const world = new ScriptedDotWorld();

    world.addOurMessage(prompt, testStartTime - 7_200_000);
    world.addDotMessage("Old answer.", testStartTime - 7_100_000);
    world.sendCompleted();
    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("New answer."));
      page.after(2_000, () => page.sendInProgress());
      page.keepSocketAlive(minuteMilliseconds);
      page.after(20_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("New answer.");
  });

  test('is not done at "On it." while heartbeats go on, even with no status frame at all', async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.sendHeartbeats(2_000, 15 * minuteMilliseconds);
    };

    const { ending } = await runTask(world, 3 * minuteMilliseconds);

    expect(ending).toEqual({
      kind: "failed",
      error:
        "Dot did not finish within 3 minutes. The task was not sent again.",
    });
  });

  test("is done when the only end signal is that the heartbeats stop", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(50_000, () => page.addDotMessage("The invoice was paid."));
      page.sendHeartbeats(2_000, 60_000);
      page.keepSocketAlive(10 * minuteMilliseconds);
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("On it.\n\nThe invoice was paid.");
    // The last heartbeat came at about 60 s. The end waits a minute after it.
    expect(world.clock.now()).toBeGreaterThanOrEqual(
      testStartTime + 2 * minuteMilliseconds - 12_000,
    );
  });

  test('returns the whole answer when heartbeats run across a long gap after "On it."', async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(24_000, () => page.addDotMessage("On it."));
      page.sendHeartbeats(2_000, 281_000);
      page.after(270_000, () => page.addDotMessage("The whole answer."));
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("On it.\n\nThe whole answer.");
    expect(world.clock.now()).toBeGreaterThanOrEqual(
      testStartTime + 281_000 + minuteMilliseconds - 12_000,
    );
  });

  test("is done at a completed status that follows heartbeats, without waiting a minute", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("Done early."));
      page.sendHeartbeats(2_000, 20_000);
      page.after(21_000, () => page.sendCompleted());
      page.keepSocketAlive(5 * minuteMilliseconds);
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(world.clock.now()).toBeLessThan(testStartTime + 60_000);
  });

  test("does not end early when an old completed is replayed after a Dot message, and Dot's turn starts later", async () => {
    const world = createIdleWorld();

    world.onSend = function playTimeline(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(500, () => page.addDotMessage("Dot posted this on its own."));
      // The page subscribes again: no turn first, then the old completed.
      page.after(800, () => page.sendFrame(createAttachingFrame()));
      page.after(1_000, () => page.sendCompleted());
      page.after(30_000, () => page.sendInProgress());
      page.keepSocketAlive(3 * minuteMilliseconds);
      page.after(100_000, () => page.addDotMessage("The full answer."));
      page.after(140_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe(
      "Dot posted this on its own.\n\nThe full answer.",
    );
    expect(world.clock.now()).toBeGreaterThanOrEqual(testStartTime + 140_000);
  });

  test("saves sending before the send and the message id after it", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("Yes."));
      page.after(2_000, () => page.sendInProgress());
      page.after(10_000, () => page.sendCompleted());
    };

    const { steps } = await runTask(world);

    expect(steps.calls[0]).toBe("beforeSend after 0 clicks");
    expect(steps.calls[1]).toMatch(/^afterOurMessage message-/);
  });

  test("fails with a timeout and never sends the prompt again", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      page.keepSocketAlive(15 * minuteMilliseconds);
    };

    const { ending } = await runTask(world, 10 * minuteMilliseconds);

    expect(ending).toEqual({
      kind: "failed",
      error:
        "Dot did not finish within 10 minutes. The task was not sent again.",
    });
    expect(world.clickTimes).toHaveLength(1);
    expect(world.typedPrompts).toEqual([prompt]);
  });

  test("reloads the page once when the socket goes silent, and the task still ends", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      // The socket dies right after the first status. Frames are lost until a reload.
      page.after(3_000, () => {
        page.isSocketDead = true;
      });
    };
    world.onReload = function playLiveStatusAfterReload() {
      world.after(1_000, () => world.sendInProgress());
      world.after(2_000, () => world.addDotMessage("The answer."));
      world.after(3_000, () => world.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(world.visitedUrls).toEqual(["https://chatgpt.com/dots/dot-test-id"]);
    // The listener of the old page was removed, and a new one started.
    expect(world.startedListenerCount).toBe(2);
    expect(world.activeListeners.size).toBe(1);
  });

  test("fails after three reloads that bring no live status back", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.after(2_000, () => page.sendInProgress());
      page.after(3_000, () => {
        page.isSocketDead = true;
      });
    };
    // Every reload brings the page back, and the socket dies again at once.
    world.onReload = function killSocketAgain() {
      world.after(500, () => {
        world.isSocketDead = true;
      });
    };

    const { ending } = await runTask(world);

    expect(ending).toEqual({
      kind: "failed",
      error: "Dot's live updates stopped and a reload did not bring them back.",
    });
    expect(world.visitedUrls).toHaveLength(3);
  });

  test("takes a completed status after a reload only when Dot has been quiet for a minute", async () => {
    const world = createIdleWorld();
    let reloadedAt = 0;

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      // Dot starts and finishes while the socket is dead, so no status is heard.
      page.isSocketDead = true;
      page.after(2_000, () => page.sendInProgress());
      page.after(170_000, () => page.addDotMessage("A late bubble."));
      page.after(175_000, () => page.sendCompleted());
    };
    // The page is told Dot's current status when it subscribes again.
    world.onReload = function noteReload() {
      reloadedAt = world.clock.now();
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("On it.\n\nA late bubble.");
    // The late bubble is only seconds old at the reload, so the end waits a minute.
    const lateBubbleTime = testStartTime + 170_000;

    expect(reloadedAt).toBeGreaterThan(0);
    expect(world.clock.now()).toBeGreaterThanOrEqual(lateBubbleTime + 60_000);
  });

  test("fails when frames flow but none is a live status for ten minutes", async () => {
    const world = createIdleWorld();

    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("On it."));
      page.keepSocketAlive(15 * minuteMilliseconds);
    };

    const { ending } = await runTask(world);

    expect(ending).toEqual({
      kind: "failed",
      error:
        "Dot's live updates look different from what the bridge knows, so it cannot tell when Dot is done.",
    });
  });

  test("fails with a not-confirmed error when the click throws and our message never shows", async () => {
    const world = createIdleWorld();

    world.clickThrows = true;
    world.onSend = function sendNothing() {};

    const { ending } = await runTask(world);

    expect(ending).toEqual({ kind: "failed", error: sendNotConfirmedError });
    // The prompt was typed and clicked once, and never again.
    expect(world.typedPrompts).toHaveLength(1);
    expect(world.clickTimes).toHaveLength(1);
  });

  test("goes on when the click throws but our message is in the room", async () => {
    const world = createIdleWorld();

    world.clickThrows = true;
    world.onSend = function landDespiteTimeout(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("Yes."));
      page.after(2_000, () => page.sendInProgress());
      page.after(10_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
    expect(ending.answer.words).toBe("Yes.");
    expect(world.clickTimes).toHaveLength(1);
  });

  test("fails with the not-confirmed error, never with the prompt in it", async () => {
    const world = createIdleWorld();

    world.onSend = function sendNothing() {};

    const { ending } = await runTask(world);

    expect(ending.kind).toBe("failed");
    expect(JSON.stringify(ending)).not.toContain("invoice");
  });

  test("reads the room again after a rate limit", async () => {
    const world = createIdleWorld();
    const rateLimit = {
      kind: "answered",
      http: { status: 429, bodyText: "{}" },
    } as const;

    world.listAttempts.push(rateLimit, rateLimit);
    world.onSend = function playWork(page, sentPrompt) {
      page.addOurMessage(sentPrompt);
      page.after(1_000, () => page.addDotMessage("Yes."));
      page.after(2_000, () => page.sendInProgress());
      page.after(10_000, () => page.sendCompleted());
    };

    const { ending } = await runTask(world);

    expectDone(ending);
  });

  test("stops at once when ChatGPT is signed out", async () => {
    const world = createIdleWorld();

    world.listAttempts.push({ kind: "signed-out" });

    const session = world.createSession();
    const failure = await runDotTask(
      session,
      prompt,
      createRecordedSteps(world),
      { clock: world.clock, timeoutMs: minuteMilliseconds },
    ).catch(function keepFailure(error: unknown) {
      return error;
    });

    expect(isDotSignedOutError(failure)).toBe(true);
    expect(world.clickTimes).toHaveLength(0);
  });

  test("keeps a failure message free of the reply ChatGPT sent", async () => {
    const world = createIdleWorld();
    const failedReply = {
      kind: "answered",
      http: { status: 500, bodyText: "someone@example.test said: invoice" },
    } as const;

    world.listAttempts.push(failedReply, failedReply, failedReply);

    const session = world.createSession();
    const failure = await runDotTask(
      session,
      prompt,
      createRecordedSteps(world),
      { clock: world.clock, timeoutMs: minuteMilliseconds },
    ).catch(function keepFailure(error: unknown) {
      return error;
    });

    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).toContain("HTTP 500");
    expect(String(failure)).not.toContain("someone@example.test");
    expect(String(failure)).not.toContain("invoice");
  });
});

describe("watchDotTask", () => {
  test("ends a working task whose Dot has been quiet for a minute, found by its id", async () => {
    const world = new ScriptedDotWorld();
    const ours = world.addOurMessage(prompt, testStartTime - 600_000);

    world.addDotMessage("On it.", testStartTime - 590_000);
    world.addDotMessage("The answer.", testStartTime - 300_000);

    const session = world.createSession();

    world.sendCompleted();

    const ending = await watchDotTask(
      session,
      prompt,
      { ourMessageId: ours.id },
      { clock: world.clock, timeoutMs: 30 * minuteMilliseconds },
    );

    expectDone(ending);
    expect(ending.answer.words).toBe("On it.\n\nThe answer.");
  });

  test("ends from the completed status the page replays at the subscribe, well before the socket goes silent", async () => {
    const world = new ScriptedDotWorld();
    const ours = world.addOurMessage(prompt, testStartTime - 600_000);

    world.addDotMessage("On it.", testStartTime - 590_000);
    world.addDotMessage("The answer.", testStartTime - 300_000);
    world.sendCompleted();

    // Other frames keep the socket alive for fifteen minutes.
    world.keepSocketAlive(15 * minuteMilliseconds);

    const ending = await watchDotTask(
      world.createSession(),
      prompt,
      { ourMessageId: ours.id },
      { clock: world.clock, timeoutMs: 30 * minuteMilliseconds },
    );

    expectDone(ending);
    expect(world.clock.now()).toBeLessThan(
      testStartTime + 3 * minuteMilliseconds,
    );
  });

  test("finds the message by its prompt and send time when its id was not saved", async () => {
    const world = new ScriptedDotWorld();

    world.addOurMessage(prompt, testStartTime - 86_400_000);
    world.addDotMessage("Yesterday's answer.", testStartTime - 86_300_000);
    world.addOurMessage(prompt, testStartTime - 600_000);
    world.addDotMessage("Today's answer.", testStartTime - 300_000);

    const session = world.createSession();

    world.sendCompleted();

    const ending = await watchDotTask(
      session,
      prompt,
      { sentAt: testStartTime - 600_000 },
      { clock: world.clock, timeoutMs: 30 * minuteMilliseconds },
    );

    expectDone(ending);
    expect(ending.answer.words).toBe("Today's answer.");
  });

  test("fails loudly when it cannot find the message", async () => {
    const world = new ScriptedDotWorld();

    world.addDotMessage("Something else.", testStartTime - 600_000);

    const ending = await watchDotTask(
      world.createSession(),
      prompt,
      { ourMessageId: "message-that-is-gone" },
      { clock: world.clock, timeoutMs: 30 * minuteMilliseconds },
    );

    expect(ending.kind).toBe("failed");
  });
});

describe("waitUntilDotIdle", () => {
  test("is idle when Dot's last turn is over and no heartbeat comes for a minute", async () => {
    const world = createIdleWorld();

    await expect(
      waitUntilDotIdle(world.createSession(), world.clock),
    ).resolves.toBe("idle");
    expect(world.clock.now()).toBeGreaterThanOrEqual(
      testStartTime + minuteMilliseconds,
    );
  });

  test("is idle while the page cycles between no turn and a live error", async () => {
    const world = new ScriptedDotWorld();
    const session = world.createSession();

    world.cycleIdlePage(5 * minuteMilliseconds);

    await expect(waitUntilDotIdle(session, world.clock)).resolves.toBe("idle");
    expect(world.clock.now()).toBeLessThan(
      testStartTime + 2 * minuteMilliseconds,
    );
  });

  test("is idle when the page only cycles live errors, with no turn in them", async () => {
    const world = new ScriptedDotWorld();
    const session = world.createSession();

    world.after(1_000, () => world.sendFrame(createLiveErrorFrame()));

    await expect(waitUntilDotIdle(session, world.clock)).resolves.toBe("idle");
  });

  test("says busy while a heartbeat comes within a minute, even without a turn in progress", async () => {
    const world = new ScriptedDotWorld();
    const session = world.createSession();

    world.cycleIdlePage(15 * minuteMilliseconds);
    world.sendHeartbeats(1_000, 15 * minuteMilliseconds);

    await expect(waitUntilDotIdle(session, world.clock)).resolves.toBe("busy");
  });

  test("is idle a minute after the heartbeats stop", async () => {
    const world = new ScriptedDotWorld();
    const session = world.createSession();

    world.cycleIdlePage(10 * minuteMilliseconds);
    world.sendHeartbeats(1_000, 100_000);

    await expect(waitUntilDotIdle(session, world.clock)).resolves.toBe("idle");
    expect(world.clock.now()).toBeGreaterThanOrEqual(
      testStartTime + 100_000 + minuteMilliseconds - 11_000,
    );
  });

  test("says busy when Dot never goes idle", async () => {
    const world = new ScriptedDotWorld();
    const session = world.createSession();

    world.sendInProgress();
    world.keepSocketAlive(15 * minuteMilliseconds);

    await expect(waitUntilDotIdle(session, world.clock)).resolves.toBe("busy");
  });

  test("says unknown when no frame of a known kind is ever heard", async () => {
    const world = new ScriptedDotWorld();

    world.keepSocketAlive(15 * minuteMilliseconds);

    await expect(
      waitUntilDotIdle(world.createSession(), world.clock),
    ).resolves.toBe("unknown");
  });
});

describe("findTurnEnding", () => {
  const completedTurn = {
    turnStatus: "completed",
    isActive: false,
    revision: 1,
  } as const;
  const inProgressTurn = {
    turnStatus: "in_progress",
    isActive: true,
    revision: 1,
  } as const;
  const noHeartbeat = { lastHeartbeatAt: null, listeningSince: 0 };

  test("is working before any signal after the send", () => {
    expect(
      findTurnEnding(
        {
          changes: [{ sequence: 1, at: 0, signal: "completed" }],
          sequence: 1,
          latestTurn: completedTurn,
          ...noHeartbeat,
        },
        1,
        false,
        10 * minuteMilliseconds,
      ),
    ).toBe("working");
  });

  test("has ended after in progress and then completed", () => {
    expect(
      findTurnEnding(
        {
          changes: [
            { sequence: 1, at: 0, signal: "completed" },
            { sequence: 2, at: 1_000, signal: "in_progress" },
            { sequence: 3, at: 2_000, signal: "completed" },
          ],
          sequence: 3,
          latestTurn: completedTurn,
          ...noHeartbeat,
        },
        1,
        false,
        3_000,
      ),
    ).toBe("ended");
  });

  test("has ended after a heartbeat and then completed", () => {
    expect(
      findTurnEnding(
        {
          changes: [
            { sequence: 2, at: 1_000, signal: "heartbeat" },
            { sequence: 3, at: 2_000, signal: "completed" },
          ],
          sequence: 3,
          latestTurn: completedTurn,
          lastHeartbeatAt: 1_000,
          listeningSince: 0,
        },
        1,
        false,
        12_000,
      ),
    ).toBe("ended");
  });

  test("keeps working on a completed status while heartbeats still come", () => {
    expect(
      findTurnEnding(
        {
          changes: [
            { sequence: 2, at: 1_000, signal: "heartbeat" },
            { sequence: 3, at: 2_000, signal: "completed" },
            { sequence: 4, at: 3_000, signal: "heartbeat" },
          ],
          sequence: 9,
          latestTurn: completedTurn,
          lastHeartbeatAt: 9_000,
          listeningSince: 0,
        },
        1,
        false,
        10_000,
      ),
    ).toBe("working");
  });

  test("does not take a completed status that came before the work", () => {
    expect(
      findTurnEnding(
        {
          changes: [
            { sequence: 2, at: 1_000, signal: "completed" },
            { sequence: 3, at: 2_000, signal: "heartbeat" },
          ],
          sequence: 3,
          latestTurn: completedTurn,
          lastHeartbeatAt: 2_000,
          listeningSince: 0,
        },
        1,
        false,
        3_000,
      ),
    ).toBe("working");
  });

  test("is working while heartbeats come, and has ended a minute after the last one", () => {
    const heardWork = {
      changes: [
        { sequence: 2, at: 1_000, signal: "heartbeat" as const },
        { sequence: 3, at: 2_000, signal: "none" as const },
      ],
      sequence: 3,
      latestTurn: { turnStatus: "none", isActive: null, revision: 1 } as const,
      lastHeartbeatAt: 50_000,
      listeningSince: 0,
    };

    expect(findTurnEnding(heardWork, 1, false, 100_000)).toBe("working");
    expect(findTurnEnding(heardWork, 1, false, 110_000)).toBe("ended");
  });

  test("is working while the latest turn is in progress, however quiet the heartbeats are", () => {
    expect(
      findTurnEnding(
        {
          changes: [{ sequence: 2, at: 1_000, signal: "in_progress" }],
          sequence: 2,
          latestTurn: inProgressTurn,
          lastHeartbeatAt: null,
          listeningSince: 0,
        },
        1,
        false,
        30 * minuteMilliseconds,
      ),
    ).toBe("working");
  });

  test("does not accept a completed status without work, unless a start can be missed", () => {
    const watcher = {
      changes: [{ sequence: 2, at: 1_000, signal: "completed" as const }],
      sequence: 2,
      latestTurn: completedTurn,
      ...noHeartbeat,
    };

    expect(findTurnEnding(watcher, 1, false, 2_000)).toBe("working");
    expect(findTurnEnding(watcher, 1, true, 2_000)).toBe("maybe-ended");
  });
});

describe("openDotSession", () => {
  function createChromeThatOpens(tab: ChromeTab): {
    browser: AttachedChrome;
    openedUrls: string[];
  } {
    const openedUrls: string[] = [];
    const browser: AttachedChrome = {
      async findOrOpenPage() {
        throw new Error("The user's own ChatGPT tab must not be used.");
      },
      async findOrOpenMatchingPage() {
        throw new Error("The user's own ChatGPT tab must not be used.");
      },
      async findOpenPage() {
        return null;
      },
      async focusOpenPage() {
        return null;
      },
      async openPage() {
        throw new Error("The bridge's shared ChatGPT tab must not be closed.");
      },
      async openSeparatePage(url) {
        openedUrls.push(url);

        return tab;
      },
      onDisconnected() {},
      async disconnect() {},
    };

    return { browser, openedUrls };
  }

  test("opens Dot in a tab of its own and starts listening before the page opens", async () => {
    const world = new ScriptedDotWorld();
    const tab = world.createTab();
    const originalGoto = tab.goto.bind(tab);
    let listenersWhenPageOpened = -1;

    tab.goto = async function recordListeners(url) {
      listenersWhenPageOpened = world.activeListeners.size;
      await originalGoto(url);
    };

    const { browser, openedUrls } = createChromeThatOpens(tab);
    const session = await openDotSession(
      browser,
      async function sendDirectly(sendWork) {
        await sendWork();
      },
      world.clock,
    );

    expect(openedUrls).toEqual(["https://chatgpt.com/"]);
    expect(world.visitedUrls).toEqual(["https://chatgpt.com/dots/dot-test-id"]);
    expect(listenersWhenPageOpened).toBe(1);

    await closeDotSession(session);

    expect(world.activeListeners.size).toBe(0);
  });

  test("refuses to type when the page is not Dot's page", async () => {
    const world = new ScriptedDotWorld();
    const tab = world.createTab();

    tab.url = function loginAddress() {
      return "https://chatgpt.com/auth/login";
    };

    const { browser } = createChromeThatOpens(tab);

    await expect(
      openDotSession(
        browser,
        async function sendDirectly(sendWork) {
          await sendWork();
        },
        world.clock,
      ),
    ).rejects.toThrow("Nothing was sent.");
  });

  test("stops with a human-check message and does not try to pass the check", async () => {
    const world = new ScriptedDotWorld();
    const tab = world.createTab();
    const scriptedEvaluate = tab.evaluate.bind(tab);

    tab.count = async function showNoComposer() {
      return 0;
    };
    tab.evaluate = async function showHumanCheck<Argument, Expected>(
      browserFunction: (argument: Argument) => Expected | Promise<Expected>,
      argument?: Argument,
    ): Promise<Expected> {
      if (browserFunction.name == "isHumanCheckShown") {
        return true as Expected;
      }

      return await scriptedEvaluate(browserFunction, argument);
    };

    const { browser } = createChromeThatOpens(tab);

    await expect(
      openDotSession(
        browser,
        async function sendDirectly(sendWork) {
          await sendWork();
        },
        world.clock,
      ),
    ).rejects.toThrow("ChatGPT asks for a human check.");
  });
});

// A page whose sidebar shows this id and that shows no human check.
function createSidebarReader(sidebarId: string): ChromeTab["evaluate"] {
  return async function readSidebar<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
  ): Promise<Expected> {
    if (browserFunction.name == "isHumanCheckShown") {
      return false as Expected;
    }

    return sidebarId as Expected;
  };
}

describe("waitForDotPageId", () => {
  test("says the account has no Dot when the sidebar shows none", async () => {
    const page = createIdleTab({
      async count() {
        return 1;
      },
      evaluate: createSidebarReader(""),
    });

    await expect(
      waitForDotPageId(page, new SteppedDotClock(), 30),
    ).rejects.toThrow("This ChatGPT account has no Dot.");
  });

  test.each([
    ["a path", "../settings"],
    ["a query", "abc?x=1"],
    ["a space", "abc def"],
    ["a very long id", "a".repeat(101)],
  ])("treats an id with %s as no Dot", async (_caseName, badId) => {
    const page = createIdleTab({
      async count() {
        return 1;
      },
      evaluate: createSidebarReader(badId),
    });

    await expect(
      waitForDotPageId(page, new SteppedDotClock(), 30),
    ).rejects.toThrow("This ChatGPT account has no Dot.");
  });

  test("returns the id from the sidebar", async () => {
    const page = createIdleTab({
      evaluate: createSidebarReader("abc~def"),
    });

    await expect(
      waitForDotPageId(page, new SteppedDotClock(), 30),
    ).resolves.toBe("abc~def");
  });
});

describe("createAnswer", () => {
  test("cuts an answer above the size limit and says it was cut", () => {
    const longMessage = {
      id: "message-1",
      createdAt: testStartTime,
      isOurs: false,
      words: "é".repeat(700_000),
      choices: ["Thanks"],
    };
    const answer = createAnswer([longMessage], "https://chatgpt.com/dots/x");

    expect(answer.wasCut).toBe(true);
    expect(Buffer.byteLength(answer.words)).toBeLessThanOrEqual(1024 * 1024);
    expect(answer.words.includes("�")).toBe(false);
    expect(answer.choices).toEqual(["Thanks"]);
  });

  test("keeps the lists of ids and chips within the limits a saved answer loads", () => {
    const manyMessages = Array.from({ length: 1_200 }, (_unused, index) => ({
      id: `message-${index}`,
      createdAt: index,
      isOurs: false,
      words: "Part.",
      choices: Array.from(
        { length: 15 },
        (_chip, chipNumber) => `${chipNumber}`,
      ),
    }));
    const answer = createAnswer(manyMessages, "https://chatgpt.com/dots/x");

    expect(answer.messageIds).toHaveLength(1_000);
    expect(answer.choices).toHaveLength(10);
    expect(answer.words.split("\n\n")).toHaveLength(1_200);
  });

  test("keeps a small answer whole, with the chips of the last message", () => {
    const answer = createAnswer(
      [
        {
          id: "a",
          createdAt: 1,
          isOurs: false,
          words: "On it.",
          choices: ["First"],
        },
        {
          id: "b",
          createdAt: 2,
          isOurs: false,
          words: "Done.",
          choices: ["Second"],
        },
      ],
      "https://chatgpt.com/dots/x",
    );

    expect(answer.words).toBe("On it.\n\nDone.");
    expect(answer.choices).toEqual(["Second"]);
    expect(answer.messageIds).toEqual(["a", "b"]);
    expect(answer.wasCut).toBe(false);
  });
});
