// Collapses the whitespace a chat page puts between words.
// "Hello\n  there" becomes "Hello there".

export function collapsePageWords(spacedWords: string): string {
  let collapsedWords = "";
  let wasPreviousSpace = false;

  for (const character of spacedWords) {
    const isSpace = " \n\r\t\f\v\u00a0".includes(character);

    if (isSpace) {
      wasPreviousSpace = collapsedWords.length > 0;
      continue;
    }

    if (wasPreviousSpace) {
      collapsedWords += " ";
    }

    wasPreviousSpace = false;
    collapsedWords += character;
  }

  return collapsedWords;
}
