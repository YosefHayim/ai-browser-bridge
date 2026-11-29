export function isMissingFile(error: unknown): boolean {
  const isObject = typeof error == "object";
  if (isObject == false) return false;
  if (error == null) return false;

  const hasCode = "code" in error;
  if (hasCode == false) return false;

  return error.code == "ENOENT";
}
