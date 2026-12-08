import { expect, test } from "vitest";
import { removeSpaces } from "./text-characters.ts";

test("removeSpaces drops every space, tab and line break", () => {
  const joinedWords = removeSpaces("Answer in one word.\n\n\tWhat\u00a0color");

  expect(joinedWords).toBe("Answerinoneword.Whatcolor");
});
