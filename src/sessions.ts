import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

export interface SessionLogEntry {
  type: "ask" | "tool" | "connect";
  provider: "chatgpt";
  createdAt: string;
  details: Record<string, unknown>;
}

export function createSessionId(): string {
  return randomUUID();
}

export async function appendSessionEvent(
  repoRoot: string,
  sessionId: string,
  event: SessionLogEntry,
): Promise<void> {
  const sessionDirectory = join(repoRoot, ".bridge", "sessions");
  await mkdir(sessionDirectory, { recursive: true });

  const sessionLine = `${JSON.stringify({ sessionId, ...event })}\n`;
  await appendFile(join(sessionDirectory, `${sessionId}.jsonl`), sessionLine, "utf8");
}
