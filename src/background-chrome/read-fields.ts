// Reads single fields out of a message that crossed the socket. A field of the
// wrong type stops the call with an error that names the field.

import { isLoopbackCdpUrl, isPortNumber } from "@/browser/cdp-address.ts";

export function pickFields(
  unparsedFields: unknown,
  failure: string,
): Record<string, unknown> {
  if (
    unparsedFields == null ||
    typeof unparsedFields != "object" ||
    Array.isArray(unparsedFields)
  ) {
    throw new Error(failure);
  }

  const copiedFields: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(unparsedFields)) {
    copiedFields[key] = field;
  }

  return copiedFields;
}

export function pickRequiredString(
  fields: Record<string, unknown>,
  key: string,
): string {
  const field = fields[key];
  const isFieldMissing = typeof field != "string" || field.length == 0;

  if (isFieldMissing) {
    throw new Error(`Background Chrome process is missing ${key}.`);
  }

  return field;
}

export function pickOptionalString(
  fields: Record<string, unknown>,
  key: string,
): string | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  if (typeof field != "string") {
    throw new Error(
      `Background Chrome process received ${key} as the wrong type.`,
    );
  }

  return field;
}

export function pickFilePaths(
  fields: Record<string, unknown>,
): readonly string[] | undefined {
  const listedPaths = fields["filePaths"];

  if (listedPaths == null) {
    return undefined;
  }

  if (Array.isArray(listedPaths) == false) {
    throw new Error(
      "Background Chrome process received filePaths as the wrong type.",
    );
  }

  const filePaths: string[] = [];

  for (const filePath of listedPaths) {
    if (typeof filePath != "string") {
      throw new Error(
        "Background Chrome process received filePaths as the wrong type.",
      );
    }

    filePaths.push(filePath);
  }

  if (filePaths.length == 0) {
    return undefined;
  }

  return filePaths;
}

export function pickOptionalNumber(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  if (typeof field != "number" || Number.isFinite(field) == false) {
    throw new Error(
      `Background Chrome process received ${key} as the wrong type.`,
    );
  }

  return field;
}

export function pickOptionalWholeNumber(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  const isPositiveWholeNumber =
    typeof field == "number" && Number.isInteger(field) && field > 0;

  if (isPositiveWholeNumber == false) {
    throw new Error(
      `Background Chrome process received ${key} as the wrong type.`,
    );
  }

  return field;
}

export function pickOptionalPort(
  fields: Record<string, unknown>,
  key: string,
): number | undefined {
  const field = fields[key];

  if (field == null) {
    return undefined;
  }

  const isPort = typeof field == "number" && isPortNumber(field);

  if (isPort == false) {
    throw new Error(
      `Background Chrome process received ${key} outside 1 to 65535.`,
    );
  }

  return field;
}

// The socket is private, but the process still refuses a remote Chrome on its own.
export function pickOptionalCdpUrl(
  fields: Record<string, unknown>,
): string | undefined {
  const cdpUrl = pickOptionalString(fields, "cdpUrl");

  if (cdpUrl == null) {
    return undefined;
  }

  const isCdpUrlLocal = isLoopbackCdpUrl(cdpUrl);

  if (isCdpUrlLocal == false) {
    throw new Error(
      "Background Chrome process received a cdpUrl that is not on this computer.",
    );
  }

  return cdpUrl;
}
