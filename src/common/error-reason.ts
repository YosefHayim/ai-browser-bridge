// The words of a thrown error, for a message that tells the user what went wrong.

export function pickErrorReason(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}
