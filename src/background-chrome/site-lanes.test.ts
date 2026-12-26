// Checks how calls for one site take turns and share the separate-tab seats.

import { describe, expect, test } from "vitest";
import { SiteLanes } from "./site-lanes.ts";

// Lets every waiting promise step run before the test looks again.
async function settlePromises(): Promise<void> {
  for (let step = 0; step < 10; step += 1) {
    await Promise.resolve();
  }
}

describe("SiteLanes", () => {
  test("starts calls for one site one after another, in arrival order", async () => {
    const siteLanes = new SiteLanes(3);
    const startedCalls: string[] = [];
    const firstTurn = await siteLanes.takeTurn("chatgpt", false);

    startedCalls.push("first");

    const secondTurn = siteLanes
      .takeTurn("chatgpt", false)
      .then(function markSecondStarted(turn) {
        startedCalls.push("second");
        return turn;
      });
    const thirdTurn = siteLanes
      .takeTurn("chatgpt", false)
      .then(function markThirdStarted(turn) {
        startedCalls.push("third");
        return turn;
      });

    await settlePromises();
    expect(startedCalls).toEqual(["first"]);

    firstTurn.finish();
    (await secondTurn).finish();
    (await thirdTurn).finish();

    expect(startedCalls).toEqual(["first", "second", "third"]);
  });

  test("lets calls for different sites run at the same time", async () => {
    const siteLanes = new SiteLanes(3);

    await siteLanes.takeTurn("chatgpt", false);

    await expect(siteLanes.takeTurn("claude", false)).resolves.toBeDefined();
  });

  test("starts the next call once the turn is passed, before the call finishes", async () => {
    const siteLanes = new SiteLanes(3);
    const firstTurn = await siteLanes.takeTurn("chatgpt", true);
    let hasSecondStarted = false;

    void siteLanes.takeTurn("chatgpt", true).then(function markStarted() {
      hasSecondStarted = true;
    });

    await settlePromises();
    expect(hasSecondStarted).toBe(false);

    firstTurn.passTurn();
    await settlePromises();
    expect(hasSecondStarted).toBe(true);
  });

  test("keeps at most three separate-tab calls for one site at once", async () => {
    const siteLanes = new SiteLanes(3);
    const unparsedTurns = [];

    for (let seat = 0; seat < 3; seat += 1) {
      const turn = await siteLanes.takeTurn("chatgpt", true);

      turn.passTurn();
      unparsedTurns.push(turn);
    }

    let hasFourthStarted = false;

    void siteLanes.takeTurn("chatgpt", true).then(function markStarted() {
      hasFourthStarted = true;
    });

    await settlePromises();
    expect(hasFourthStarted).toBe(false);

    // A call that needs no seat still gets its turn while the seats are full.
    const plainTurn = await siteLanes.takeTurn("chatgpt", false);

    plainTurn.finish();
    unparsedTurns[0]?.finish();
    await settlePromises();
    expect(hasFourthStarted).toBe(true);
  });

  test("frees a seat once even when finish is called twice", async () => {
    const siteLanes = new SiteLanes(1);
    const firstTurn = await siteLanes.takeTurn("chatgpt", true);

    firstTurn.finish();
    firstTurn.finish();

    const secondTurn = await siteLanes.takeTurn("chatgpt", true);
    let hasThirdStarted = false;

    void siteLanes.takeTurn("chatgpt", true).then(function markStarted() {
      hasThirdStarted = true;
    });

    await settlePromises();
    expect(hasThirdStarted).toBe(false);

    secondTurn.finish();
    await settlePromises();
    expect(hasThirdStarted).toBe(true);
  });
});
