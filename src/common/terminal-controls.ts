// Removes characters that let a web page steer the terminal.
// A reply could hold escape codes that clear the screen, retitle the window, or hide text.

export function removeTerminalControls(printable: string): string {
  let safeCharacters = "";

  for (const character of printable) {
    if (isControlCharacter(character)) {
      continue;
    }

    if (isDirectionControl(character)) {
      continue;
    }

    safeCharacters += character;
  }

  return safeCharacters;
}

// For a saved file: escape codes still go, so printing the file stays safe,
// but direction marks stay because Hebrew and Arabic text needs them.
export function removeControlCharacters(printable: string): string {
  let safeCharacters = "";

  for (const character of printable) {
    if (isControlCharacter(character)) {
      continue;
    }

    safeCharacters += character;
  }

  return safeCharacters;
}

// Line breaks and tabs stay. Every other control character goes.
function isControlCharacter(character: string): boolean {
  if (character == "\n") {
    return false;
  }

  if (character == "\t") {
    return false;
  }

  const code = character.codePointAt(0) ?? 0;
  // \u0000 to \u001f: C0 controls, including ESC (\u001b) and carriage return.
  const isC0Control = code <= 0x1f;
  // \u007f: delete.
  const isDelete = code == 0x7f;
  // \u0080 to \u009f: C1 controls, including the one-byte CSI (\u009b).
  const isC1Control = code >= 0x80 && code <= 0x9f;

  return isC0Control || isDelete || isC1Control;
}

// The marks that flip text direction can hide what a line really says.
function isDirectionControl(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  // \u200e, \u200f, and \u061c: marks that set the direction of nearby text.
  const isDirectionMark = code == 0x200e || code == 0x200f || code == 0x061c;
  // \u202a to \u202e: bidirectional embeddings and overrides.
  const isDirectionOverride = code >= 0x202a && code <= 0x202e;
  // \u2066 to \u2069: bidirectional isolates.
  const isDirectionIsolate = code >= 0x2066 && code <= 0x2069;

  return isDirectionMark || isDirectionOverride || isDirectionIsolate;
}
