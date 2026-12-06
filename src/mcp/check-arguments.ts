// Checks the fields of one MCP tool call.
// Each reader accepts only the type that tool is willing to run.

export function pickArgumentFields(
  toolArguments: unknown,
): Record<string, unknown> {
  if (toolArguments == null) return {};
  if (typeof toolArguments != "object" || Array.isArray(toolArguments)) {
    throw new Error("Tool arguments must be an object");
  }

  const argumentFields: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(toolArguments)) {
    argumentFields[key] = field;
  }

  return argumentFields;
}

export function pickRequiredString(
  argumentFields: Record<string, unknown>,
  key: string,
): string {
  const argumentField = argumentFields[key];

  if (typeof argumentField != "string")
    throw new Error(`${key} must be a string`);

  return argumentField;
}

export function pickOptionalString(
  argumentFields: Record<string, unknown>,
  key: string,
): string | undefined {
  if (key in argumentFields == false) return undefined;

  const argumentField = argumentFields[key];

  if (argumentField == null) return undefined;
  if (typeof argumentField != "string")
    throw new Error(`${key} must be a string`);

  return argumentField;
}

export function pickOptionalBoolean(
  argumentFields: Record<string, unknown>,
  key: string,
): boolean | undefined {
  if (key in argumentFields == false) return undefined;

  const argumentField = argumentFields[key];

  if (argumentField == null) return undefined;
  if (typeof argumentField != "boolean")
    throw new Error(`${key} must be a boolean`);

  return argumentField;
}

export function pickOptionalPositiveInteger(
  argumentFields: Record<string, unknown>,
  key: string,
): number | undefined {
  if (key in argumentFields == false) return undefined;

  const argumentField = argumentFields[key];

  if (argumentField == null) return undefined;

  const isPositiveInteger =
    typeof argumentField == "number" &&
    Number.isInteger(argumentField) &&
    argumentField > 0;
  if (isPositiveInteger == false) {
    throw new Error(`${key} must be a positive integer`);
  }

  return argumentField;
}

export function pickRequiredStrings(
  argumentFields: Record<string, unknown>,
  key: string,
): string[] {
  const argumentField = argumentFields[key];

  if (Array.isArray(argumentField) == false || argumentField.length == 0) {
    throw new Error(`${key} must be a non-empty array of strings`);
  }

  const argumentStrings: string[] = [];
  for (const listedArgument of argumentField) {
    if (typeof listedArgument != "string") {
      throw new Error(`${key} must be a non-empty array of strings`);
    }

    argumentStrings.push(listedArgument);
  }

  return argumentStrings;
}

export function pickChoice<Choice extends string>(
  argumentFields: Record<string, unknown>,
  key: string,
  choices: readonly Choice[],
): Choice {
  const argumentField = pickRequiredString(argumentFields, key);

  for (const choice of choices) {
    if (choice == argumentField) return choice;
  }

  throw new Error(`${key} must be one of: ${choices.join(", ")}`);
}
