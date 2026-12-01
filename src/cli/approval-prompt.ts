// Asks in the terminal before a repo tool changes files or installs a package.
// Yes allows it once, s allows it for the rest of the session, and anything else denies it.

import type { Interface } from "node:readline/promises";
import type {
  ApprovalDecision,
  ToolApprovalRequest,
  UserApprovalPrompt,
} from "@/mcp/repo-tools/approvals.ts";

export class ReadlineApprovalPrompt implements UserApprovalPrompt {
  private readonly readline: Interface;

  constructor(readline: Interface) {
    this.readline = readline;
  }

  async request(request: ToolApprovalRequest): Promise<ApprovalDecision> {
    const isInteractive = process.stdin.isTTY;

    if (isInteractive == false) return "deny";

    const question =
      `\n${request.toolName} wants to ${request.kind}:\n${request.preview}\n` +
      "[y] allow once  [s] allow for this session  [n] deny: ";
    const answer = await this.readline.question(question);
    const normalized = answer.trim().toLocaleLowerCase();
    const isAllowOnce = isYesAnswer(normalized);

    if (isAllowOnce) return "allow-once";

    const isAllowSession = isSessionAnswer(normalized);

    if (isAllowSession) return "allow-session";

    return "deny";
  }
}

function isYesAnswer(normalized: string): boolean {
  const isShortAnswer = normalized == "y";

  if (isShortAnswer) return true;

  return normalized == "yes";
}

function isSessionAnswer(normalized: string): boolean {
  const isShortAnswer = normalized == "s";

  if (isShortAnswer) return true;

  return normalized == "session";
}
