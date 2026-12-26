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

// ChatGPT saves each image in a message, made or uploaded, as one part of this kind.
export function isImageAssetPart(part: unknown): boolean {
  if (typeof part != "object" || part == null || Array.isArray(part)) {
    return false;
  }

  return Reflect.get(part, "content_type") == "image_asset_pointer";
}

export function parseStringField(field: unknown): string | undefined {
  if (typeof field != "string") {
    return undefined;
  }

  return field;
}
