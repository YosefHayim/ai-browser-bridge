import { describe, expect, test } from "vitest";
import { tidyAnswerWords } from "./answer-words-reader.ts";

describe("tidyAnswerWords", () => {
  test("keeps line breaks and list lines", () => {
    const pageWords = "Steps:\n- first\n- second\n\nDone.";

    expect(tidyAnswerWords(pageWords)).toBe(pageWords);
  });

  test("keeps the lines and indent of a code block", () => {
    const pageWords = '```json\n[\n  {"id": 1}\n]\n```';

    expect(tidyAnswerWords(pageWords)).toBe(pageWords);
  });

  test("drops trailing spaces and no-break spaces at a line end", () => {
    expect(tidyAnswerWords("one  \ntwo \r\nthree")).toBe("one\ntwo\nthree");
  });

  test("squeezes three or more blank lines into one blank line", () => {
    expect(tidyAnswerWords("one\n\n\n\n\ntwo\n\nthree")).toBe(
      "one\n\ntwo\n\nthree",
    );
  });

  test("trims the whole answer", () => {
    expect(tidyAnswerWords("\n\n  one\n\n")).toBe("one");
  });
});
