import { describe, expect, test } from "vitest";
import {
  type ApprovalDecision,
  SessionApprovals,
  type ToolApprovalRequest,
  type UserApprovalPrompt,
} from "./approvals.ts";

class FixedPrompt implements UserApprovalPrompt {
  calls = 0;
  private readonly decision: ApprovalDecision;

  constructor(decision: ApprovalDecision) {
    this.decision = decision;
  }

  async request(): Promise<ApprovalDecision> {
    this.calls += 1;
    return this.decision;
  }
}

const patchRequest: ToolApprovalRequest = {
  kind: "patch",
  toolName: "apply_patch",
  preview: "src/server.ts | 4 +++-",
};

const anotherPatchRequest: ToolApprovalRequest = {
  kind: "patch",
  toolName: "apply_patch",
  preview: "src/cli/main.ts | 9 +++++++--",
};

describe("SessionApprovals", () => {
  test("allow-session grants the same Tool for the rest of the session", async () => {
    const prompt = new FixedPrompt("allow-session");
    const approvals = new SessionApprovals(prompt);

    const firstDecision = await approvals.authorize(patchRequest);
    const secondDecision = await approvals.authorize(anotherPatchRequest);

    expect(firstDecision).toBe(true);
    expect(secondDecision).toBe(true);
    expect(prompt.calls).toBe(1);
  });

  test("deny blocks the Tool call", async () => {
    const approvals = new SessionApprovals(new FixedPrompt("deny"));

    const decision = await approvals.authorize(patchRequest);

    expect(decision).toBe(false);
  });
});
