// Collapses the whitespace a chat page puts between words.
// "Hello\n  there" becomes "Hello there".

export function collapsePageText(rawText: string): string {
  var text = "";
  var wasPreviousSpace = false;

  for (const character of rawText) {
    const isSpace = " \n\r\t\f\v\u00a0".includes(character);

    if (isSpace) {
      wasPreviousSpace = text.length > 0;
      continue;
    }

    if (wasPreviousSpace) text += " ";

    wasPreviousSpace = false;
    text += character;
  }

  return text;
}
