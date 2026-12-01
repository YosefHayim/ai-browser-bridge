// Checks the fields of one MCP tool call.
// Each reader accepts only the type that tool is willing to run.

export function readArgumentRecord(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  if (typeof value != "object" || Array.isArray(value)) {
    throw new Error("Tool arguments must be an object");
  }

  const record: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    record[key] = field;
  }

  return record;
}

export function readRequiredString(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = record[key];

  if (typeof value != "string") throw new Error(`${key} must be a string`);

  return value;
}

export function readOptionalString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  if (key in record == false) return undefined;

  const value = record[key];

  if (value == null) return undefined;
  if (typeof value != "string") throw new Error(`${key} must be a string`);

  return value;
}

export function readOptionalBoolean(
  record: Record<string, unknown>,
  key: string,
): boolean | undefined {
  if (key in record == false) return undefined;

  const value = record[key];

  if (value == null) return undefined;
  if (typeof value != "boolean") throw new Error(`${key} must be a boolean`);

  return value;
}

export function readOptionalPositiveInteger(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  if (key in record == false) return undefined;

  const value = record[key];

  if (value == null) return undefined;

  const isPositiveInteger =
    typeof value == "number" && Number.isInteger(value) && value > 0;
  if (isPositiveInteger == false) {
    throw new Error(`${key} must be a positive integer`);
  }

  return value;
}

export function readRequiredStrings(
  record: Record<string, unknown>,
  key: string,
): string[] {
  const value = record[key];

  if (Array.isArray(value) == false || value.length == 0) {
    throw new Error(`${key} must be a non-empty array of strings`);
  }

  const texts: string[] = [];
  for (const item of value) {
    if (typeof item != "string") {
      throw new Error(`${key} must be a non-empty array of strings`);
    }

    texts.push(item);
  }

  return texts;
}

export function readChoice<Choice extends string>(
  record: Record<string, unknown>,
  key: string,
  choices: readonly Choice[],
): Choice {
  const value = readRequiredString(record, key);

  for (const choice of choices) {
    if (choice == value) return choice;
  }

  throw new Error(`${key} must be one of: ${choices.join(", ")}`);
}
