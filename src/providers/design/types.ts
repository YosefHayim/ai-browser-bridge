// The shapes Claude Design work hands back to callers and takes from them.

export type DesignPageKind = "home" | "project" | "other";

interface DesignPlace {
  pageKind: DesignPageKind;
  url: string;
  projectId: string | null;
  projectTitle: string | null;
}

export interface DesignStatus {
  place: DesignPlace;
  model: string | null;
  busy: boolean;
  availableCommands: readonly string[];
  manual: readonly string[];
}

export type DesignProjectKind = "projects" | "design-systems";

export type DesignShareAccess = "private" | "workspace";

export type DesignSharePermission = "view" | "comment" | "edit";

export interface DesignSharing {
  access: DesignShareAccess;
  permission: DesignSharePermission | null;
}

interface DesignProjectMarks {
  viewedAt: string | null;
  favorite: boolean;
  owned: boolean;
  sharing: DesignSharing | null;
}

export interface DesignProject {
  id: string;
  name: string;
  kind: DesignProjectKind;
  url: string;
  marks: DesignProjectMarks;
}

export interface DesignModel {
  id: string;
  label: string;
  description: string | null;
  efforts: readonly string[];
  isDefault: boolean;
}

export interface DesignSystemChoice {
  id: string;
  name: string;
  isOrgDefault: boolean;
}

export interface DesignCatalog {
  templates: readonly string[];
  models: readonly DesignModel[];
  designSystems: readonly DesignSystemChoice[];
}

interface DesignConversationMarks {
  lastOpened: string | null;
  active: boolean;
  open: boolean;
}

export interface DesignConversation {
  id: string;
  title: string;
  messageCount: number;
  marks: DesignConversationMarks;
}

export interface DesignMessage {
  id: string | null;
  role: string;
  kind: string | null;
  messageCopy: string | null;
  sentAt: string | null;
}

export interface DesignConversationRead {
  projectId: string;
  conversations: readonly DesignConversation[];
  conversation: DesignConversation;
  messages: readonly DesignMessage[];
}

export interface DesignFile {
  path: string;
  kind: string;
  size: number | null;
  mimeType: string | null;
  updatedAt: string | null;
}

export interface DesignStoredFile {
  path: string;
  version: string | null;
}

export interface DesignRemovedFile {
  path: string;
  deleted: number;
}

export interface DesignOpenedProject {
  projectId: string;
  url: string;
}

export interface DesignSentMessage {
  projectId: string;
  message: string;
  replyCopy?: string;
}

export interface DesignTurnRequest {
  conversationId?: string;
  filePaths?: readonly string[];
  waitMilliseconds?: number;
}

export interface DesignProjectRequest {
  template?: string;
  filePaths?: readonly string[];
  waitMilliseconds?: number;
}

export interface DesignShareLink {
  url: string;
  access: DesignShareAccess;
  permission: DesignSharePermission;
}
