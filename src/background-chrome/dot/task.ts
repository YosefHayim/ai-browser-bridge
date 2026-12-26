// What one Dot task is: its id, its status, and what is known about it so far.

import type { DotAnswer } from "@/chat/dot/answer.ts";

// A task id is 12 hex characters. It is checked wherever one arrives, and a
// file is only ever named from an id the queue made itself.
export const dotTaskIdPattern = /^[0-9a-f]{12}$/;
export const largestPromptCharacters = 20_000;

export type DotTaskStatus =
  | "queued"
  | "sending"
  | "working"
  | "done"
  | "failed";

export const dotTaskStatusNames: readonly string[] = [
  "queued",
  "sending",
  "working",
  "done",
  "failed",
];

export interface DotTaskTimes {
  createdAt: number;
  sentAt?: number;
  endedAt?: number;
}

export interface DotTaskProgress {
  // Our message in Dot's room, known once the room shows it.
  ourMessageId?: string;
  answer?: DotAnswer;
  error?: string;
}

export interface DotTask {
  id: string;
  prompt: string;
  status: DotTaskStatus;
  times: DotTaskTimes;
  progress: DotTaskProgress;
}
