// Recognizes a missing file from a filesystem error.
// Callers use it when a log or path is allowed to be absent.

export function isMissingFile(error: unknown): boolean {
  const isObject = typeof error == "object";

  if (isObject == false) {
    return false;
  }

  if (error == null) {
    return false;
  }

  const hasCode = "code" in error;

  if (hasCode == false) {
    return false;
  }

  return error.code == "ENOENT";
}
