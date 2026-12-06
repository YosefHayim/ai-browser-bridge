// Reads the fields of one ChatGPT JSON message.
// A message that is not a JSON object throws, and the label names that message.

export function parseMessageFields(
  httpMessage: string,
  refusalLabel: string,
): Record<string, unknown> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(httpMessage);
  } catch {
    throw new Error(`${refusalLabel} was not JSON.`);
  }

  if (typeof parsed != "object" || parsed == null || Array.isArray(parsed)) {
    throw new Error(`${refusalLabel} was not an object.`);
  }

  const copiedFields: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(parsed)) {
    copiedFields[key] = field;
  }

  return copiedFields;
}

export function pickStringField(field: unknown): string | undefined {
  if (typeof field != "string") return undefined;

  return field;
}
