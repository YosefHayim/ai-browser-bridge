import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { appendExchange, type ExchangeLine } from "@/chat/exchange-log.ts";
import type { CliOptionValues } from "../parse-args.ts";
import { runPlan } from "./plan.ts";

describe("plan", () => {
  test("prints the latest Plan turn", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-plan-"));
    const written: string[] = [];
    const write = process.stdout.write;

    try {
      await appendExchange(
        repoRoot,
        createPlanExchange("Plan: keep the old notes", "old-turn"),
      );
      await appendExchange(
        repoRoot,
        createPlanExchange(
          "Plan: ship the guard",
          "new-turn",
          "2026-12-01T00:00:02.000Z",
        ),
      );
      process.stdout.write = function capture(chunk): boolean {
        written.push(String(chunk));
        return true;
      };

      await runPlan(createPlanFlags(repoRoot), undefined);

      const printedPlan = written.join("");

      expect(printedPlan).toContain("Plan: ship the guard");
      expect(printedPlan).not.toContain("old notes");
    } finally {
      process.stdout.write = write;
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  test("says when the conversation has no plan", async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), "bridge-plan-"));
    const written: string[] = [];
    const write = process.stdout.write;

    try {
      process.stdout.write = function capture(chunk): boolean {
        written.push(String(chunk));
        return true;
      };

      await runPlan(createPlanFlags(repoRoot), undefined);
      expect(written.join("")).toBe("No plan yet.\n");
    } finally {
      process.stdout.write = write;
      await rm(repoRoot, { recursive: true, force: true });
    }
  });
});

function createPlanExchange(
  message: string,
  turnId: string,
  at?: string,
): ExchangeLine {
  const line: ExchangeLine = {
    at: "2026-12-01T00:00:01.000Z",
    turnId,
    conversationId: "kept",
    from: "opencode",
    to: "chatgpt",
    text: message,
  };

  if (at != null) line.at = at;

  return line;
}

function createPlanFlags(repo: string): CliOptionValues {
  return { asJson: false, startNew: false, follow: false, repo };
}
