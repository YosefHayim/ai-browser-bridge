// Remembers which repo tools the user allowed.
// A session grant skips the question until the process exits.

export type ApprovalKind = "read" | "write" | "install";
export type ApprovalDecision = "allow-once" | "allow-session" | "deny";

export interface ToolApprovalRequest {
  kind: ApprovalKind;
  toolName: string;
  preview: string;
}

export interface UserApprovalPrompt {
  request(request: ToolApprovalRequest): Promise<ApprovalDecision>;
}

export interface ToolApprovalGate {
  authorize(request: ToolApprovalRequest): Promise<boolean>;
}

export class SessionApprovals implements ToolApprovalGate {
  private readonly grantedKeys = new Set<string>();
  private readonly approvalPrompt: UserApprovalPrompt;

  constructor(approvalPrompt: UserApprovalPrompt) {
    this.approvalPrompt = approvalPrompt;
  }

  async authorize(request: ToolApprovalRequest): Promise<boolean> {
    const approvalKey = createApprovalKey(request);
    const isReadOnly = request.kind == "read";
    if (isReadOnly) return true;

    const isAlreadyGranted = this.grantedKeys.has(approvalKey);
    if (isAlreadyGranted) return true;

    const decision = await this.approvalPrompt.request(request);
    const isSessionGrant = decision == "allow-session";
    if (isSessionGrant) this.grantedKeys.add(approvalKey);

    return decision != "deny";
  }
}

function createApprovalKey(request: ToolApprovalRequest): string {
  return `${request.kind}:${request.toolName}`;
}
