// Remembers which repo tools the user allowed.
// A session grant skips the question until the process exits.

export type ApprovalKind = "get" | "patch" | "install";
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
    const isGetOnly = request.kind == "get";
    if (isGetOnly) return true;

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
