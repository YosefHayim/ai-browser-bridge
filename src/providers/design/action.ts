// The Claude Design operations a command can ask for, one shape per operation.

export const DESIGN_FORMATS = ["html", "pdf", "png", "zip"] as const;

export type DesignFormat = (typeof DESIGN_FORMATS)[number];

// How Claude should work on one message about a design.
export interface DesignTurn {
  model?: string;
  reasoning?: string;
  filePaths?: readonly string[];
  replyTimeoutMs?: number;
}

export interface DesignExport {
  name: "export";
  designId: string;
  format: DesignFormat;
  directory: string;
}

export type DesignAction =
  | { name: "list" }
  | { name: "create"; prompt: string; turn: DesignTurn }
  | { name: "send"; designId: string; message: string; turn: DesignTurn }
  | { name: "open"; designId: string }
  | DesignExport;
