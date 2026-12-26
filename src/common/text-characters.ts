// Names the characters that parsing treats as a word or as space.
// Callers use these checks instead of a regular expression.

// A letter, digit, or underscore counts as one word character.
// "api_key" is one word. The hyphen in "api-key" is not.
export function isWordCharacter(character: string): boolean {
  if (character >= "A" && character <= "Z") {
    return true;
  }

  if (character >= "a" && character <= "z") {
    return true;
  }

  if (character >= "0" && character <= "9") {
    return true;
  }

  return character == "_";
}

// A space you can see, or one a web page hides in copied text.
// "hello\u00a0world" is still two words, and "\u3000" is the wide CJK space.
export function isWhitespaceCharacter(character: string): boolean {
  if (character == " ") {
    return true;
  }

  if (character == "\n") {
    return true;
  }

  if (character == "\r") {
    return true;
  }

  if (character == "\t") {
    return true;
  }

  if (character == "\f") {
    return true;
  }

  if (character == "\v") {
    return true;
  }

  // \u00a0 non-breaking space, as in "hello\u00a0world".
  if (character == "\u00a0") {
    return true;
  }

  // \u1680 ogham space mark.
  if (character == "\u1680") {
    return true;
  }

  // \u2028 line separator. \u2029 paragraph separator.
  if (character == "\u2028") {
    return true;
  }

  if (character == "\u2029") {
    return true;
  }

  // \u202f narrow no-break space. \u205f medium mathematical space.
  if (character == "\u202f") {
    return true;
  }

  if (character == "\u205f") {
    return true;
  }

  // \u3000 ideographic space, common in CJK text.
  if (character == "\u3000") {
    return true;
  }

  // \ufeff byte-order mark, often stuck to the start of a paste.
  if (character == "\ufeff") {
    return true;
  }

  const code = character.charCodeAt(0);

  // \u2000 through \u200a: en, em, thin, hair, and the other fixed spaces.
  return code >= 0x2000 && code <= 0x200a;
}

// True at the edge of a word, where a word character meets something else.
// "my token" has an edge before token. "tokens" does not, so it is not a label.
export function isWordBoundary(characters: string, index: number): boolean {
  let previous = "";
  let current = "";

  if (index > 0) {
    const earlier = characters[index - 1];

    if (earlier != null) {
      previous = earlier;
    }
  }

  if (index < characters.length) {
    const later = characters[index];

    if (later != null) {
      current = later;
    }
  }

  const previousIsWord = isWordCharacter(previous);
  const currentIsWord = isWordCharacter(current);

  return previousIsWord != currentIsWord;
}

// Drops every space and line break, because some pages show a prompt's lines
// joined with no space between them.
// "Answer in one word.\n\nWhat color" becomes "Answerinoneword.Whatcolor".
export function removeSpaces(spacedWords: string): string {
  let joinedWords = "";

  for (const character of spacedWords) {
    if (isWhitespaceCharacter(character)) {
      continue;
    }

    joinedWords += character;
  }

  return joinedWords;
}

// Turns any run of spaces into one space, and drops spaces at the ends.
// "The  branch\nis ahead" becomes "The branch is ahead".
export function collapseSpaces(spacedWords: string): string {
  const words: string[] = [];
  let word = "";

  for (const character of spacedWords) {
    if (isWhitespaceCharacter(character)) {
      if (word.length == 0) {
        continue;
      }

      words.push(word);
      word = "";
      continue;
    }

    word += character;
  }

  if (word.length > 0) {
    words.push(word);
  }

  return words.join(" ");
}
