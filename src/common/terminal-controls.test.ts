import { describe, expect, test } from "vitest";
import {
  removeControlCharacters,
  removeTerminalControls,
} from "./terminal-controls.ts";

describe("removeTerminalControls", () => {
  test("keeps ordinary text, new lines, and tabs", () => {
    expect(removeTerminalControls("Hello\tworld\nשלום 👋")).toBe(
      "Hello\tworld\nשלום 👋",
    );
  });

  test("drops escape codes a page could use to change the terminal", () => {
    const pageReply = "safe\u001b]52;c;cm0gLXJmIH4=\u0007 text\u001b[2J";

    expect(removeTerminalControls(pageReply)).toBe(
      "safe]52;c;cm0gLXJmIH4= text[2J",
    );
  });

  test("drops carriage returns, delete, and the C1 controls", () => {
    expect(removeTerminalControls("a\rb\u007fc\u009bd")).toBe("abcd");
  });

  test("drops characters that reverse the order text is shown in", () => {
    expect(removeTerminalControls("file\u202Etxt.exe\u2066x\u2069")).toBe(
      "filetxt.exex",
    );
  });
});

describe("removeTerminalControls direction marks", () => {
  test("drops the left-to-right, right-to-left, and Arabic letter marks", () => {
    expect(removeTerminalControls("a\u200eb\u200fc\u061cd")).toBe("abcd");
  });
});

describe("removeControlCharacters", () => {
  test("drops escape codes, delete, and the C1 controls", () => {
    expect(removeControlCharacters("a\u001b[2Jb\u007fc\u009bd\re")).toBe(
      "a[2Jbcde",
    );
  });

  test("keeps new lines, tabs, and the marks that order Hebrew and Arabic text", () => {
    expect(removeControlCharacters("# שלום\n\t- a\u200fb\u202ec")).toBe(
      "# שלום\n\t- a\u200fb\u202ec",
    );
  });
});
