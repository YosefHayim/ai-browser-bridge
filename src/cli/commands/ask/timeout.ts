// Reads the --timeout flag, in milliseconds.

export function readTimeout(candidate: string | undefined): number | undefined {
  if (candidate == null) {
    return undefined;
  }

  const timeoutMs = Number(candidate);
  const isInteger = Number.isInteger(timeoutMs);

  if (isInteger == false) {
    throw new Error(`Invalid timeout: ${candidate}`);
  }

  const isPositive = timeoutMs > 0;

  if (isPositive == false) {
    throw new Error(`Invalid timeout: ${candidate}`);
  }

  return timeoutMs;
}
