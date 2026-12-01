// Collapses the whitespace a Claude page puts between words.
// "Hello\n  there" becomes "Hello there".

export function collapsePageText(rawText: string): string {
  var text = "";
  var previousWasSpace = false;

  for (const character of rawText) {
    const space = " \n\r\t\f\v\u00a0".includes(character);

    if (space) {
      previousWasSpace = text.length > 0;
      continue;
    }

    if (previousWasSpace) text += " ";

    previousWasSpace = false;
    text += character;
  }

  return text;
}
