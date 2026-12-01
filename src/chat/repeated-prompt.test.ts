import { describe, expect, test } from "vitest";
import { promptRepeatsLoggedTurns } from "./repeated-prompt.ts";

const earlierTurn =
  "The branch is two commits ahead and the notes below stay in the thread so they are not typed again. ";

describe("promptRepeatsLoggedTurns", () => {
  test("refuses a prompt that is mostly text already in the thread", () => {
    const history = earlierTurn.repeat(4);
    const prompt = `${history} Please continue with the same notes.`;

    expect(promptRepeatsLoggedTurns(prompt, [history])).toBe(true);
  });

  test("allows a short quote and a new instruction", () => {
    const history = earlierTurn.repeat(4);
    const quote = history.slice(0, 80);
    const fresh = "Look at the open thread and name the next step. ".repeat(6);

    expect(promptRepeatsLoggedTurns(quote, [history])).toBe(false);
    expect(promptRepeatsLoggedTurns(fresh, [history])).toBe(false);
  });
});
