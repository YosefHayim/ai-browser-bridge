// Matches a name the caller typed to one of the labels Design shows.

export function getPlainDesignLabel(label: string): string {
  // "NFD" splits "é" into "e" plus a separate accent mark.
  const decomposed = label.normalize("NFD").toLowerCase();
  let plainLabel = "";
  let wasPreviousGap = false;

  for (const character of decomposed) {
    // "Résumé" loses its accent and becomes "resume".
    const isAccentMark = character >= "\u0300" && character <= "\u036f";

    if (isAccentMark) {
      continue;
    }

    // "Haiku 4.5" stays "haiku 4.5". Other punctuation becomes a space.
    const isLetter = character >= "a" && character <= "z";
    const isDigit = character >= "0" && character <= "9";
    const isKept = isLetter || isDigit || character == "." || character == "+";

    if (isKept == false) {
      wasPreviousGap = true;
      continue;
    }

    if (wasPreviousGap && plainLabel.length > 0) {
      plainLabel += " ";
    }

    wasPreviousGap = false;
    plainLabel += character;
  }

  return plainLabel;
}

export function findDesignLabel(
  query: string,
  labels: readonly string[],
): string | null {
  const wanted = getPlainDesignLabel(query);

  if (wanted.length == 0) {
    return null;
  }

  for (const label of labels) {
    if (getPlainDesignLabel(label) == wanted) {
      return label;
    }
  }

  for (const label of labels) {
    if (getPlainDesignLabel(label).startsWith(wanted)) {
      return label;
    }
  }

  for (const label of labels) {
    if (getPlainDesignLabel(label).includes(wanted)) {
      return label;
    }
  }

  return null;
}
