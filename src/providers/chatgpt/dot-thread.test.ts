import { describe, expect, test } from "vitest";
import { type DotMessage, listDotTurns, pickDotAnswer } from "./dot-thread.ts";

function createDotMessage(
  isOurs: boolean,
  text: string,
  choices: string[] = [],
): DotMessage {
  return { isOurs, text, choices };
}

describe("pickDotAnswer", () => {
  const messages = [
    createDotMessage(false, "Dot posted this on its own yesterday."),
    createDotMessage(true, "Can you check my mail?"),
    createDotMessage(false, "Checking…"),
    createDotMessage(false, "Found two mails.\nBoth are bills.", [
      "Pay",
      "Skip",
    ]),
  ];

  test("picks the full answer, not the first bubble", () => {
    const answer = pickDotAnswer(messages, 1);

    expect(answer?.text).toBe("Found two mails.\nBoth are bills.");
    expect(answer?.choices).toEqual(["Pay", "Skip"]);
  });

  test("ignores what Dot posted before our message", () => {
    const answer = pickDotAnswer(messages.slice(0, 2), 1);

    expect(answer).toBeNull();
  });

  test("keeps Hebrew text whole and in order", () => {
    const hebrewAnswer = "בדקתי את המייל. נמצאו שתי חשבוניות.";
    const answer = pickDotAnswer(
      [createDotMessage(true, "שלום"), createDotMessage(false, hebrewAnswer)],
      0,
    );

    expect(answer?.text).toBe(hebrewAnswer);
  });
});

describe("listDotTurns", () => {
  test("names our messages You and Dot's messages Dot", () => {
    const turns = listDotTurns([
      createDotMessage(true, "Hi"),
      createDotMessage(false, "Hello"),
    ]);

    expect(turns).toEqual([
      { speaker: "You", text: "Hi" },
      { speaker: "Dot", text: "Hello" },
    ]);
  });
});
