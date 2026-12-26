// The Claude Design operations a command can ask for, one shape per verb.

export type DesignAction =
  | { verb: "status" }
  | { verb: "list-projects"; query?: string }
  | { verb: "catalog" }
  | { verb: "choose-model"; modelName: string; effort?: string }
  | { verb: "open"; projectId: string }
  | {
      verb: "create";
      projectName: string;
      prompt?: string;
      template?: string;
      filePaths?: readonly string[];
      waitMilliseconds?: number;
    }
  | {
      verb: "send";
      projectId: string;
      message: string;
      conversationId?: string;
      filePaths?: readonly string[];
      waitMilliseconds?: number;
    }
  | { verb: "conversation"; projectId: string; conversationId?: string }
  | { verb: "new-conversation"; projectId: string }
  | { verb: "open-conversation"; projectId: string; conversationId: string }
  | {
      verb: "rename-conversation";
      projectId: string;
      conversationId: string;
      nextTitle: string;
    }
  | { verb: "rename-project"; projectId: string; nextName: string }
  | { verb: "duplicate"; projectId: string }
  | { verb: "star"; projectId: string }
  | { verb: "unstar"; projectId: string }
  | {
      verb: "design-systems";
      projectId: string;
      designSystemIds: readonly string[];
    }
  | { verb: "delete-project"; projectId: string }
  | { verb: "list-files"; projectId: string }
  | { verb: "put-files"; projectId: string; filePaths: readonly string[] }
  | { verb: "delete-files"; projectId: string; filePaths: readonly string[] }
  | {
      verb: "download-files";
      projectId: string;
      directory: string;
      filePaths?: readonly string[];
    }
  | { verb: "download-zip"; projectId: string; directory: string }
  | {
      verb: "share";
      projectId: string;
      access: string;
      permission: string;
    };
