// Shares a Design project and reads its sharing settings.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { getDesignProjectUrl } from "@/providers/design/page.ts";
import {
  DESIGN_LABEL,
  isPlainObject,
  pickStringField,
  postDesign,
} from "@/providers/design/service.ts";
import type {
  DesignShareAccess,
  DesignShareLink,
  DesignSharePermission,
  DesignSharing,
} from "@/providers/design/types.ts";

interface DesignShareWire {
  scope: string;
  linkPermission: string;
}

export async function shareProject(
  page: ChromeTab,
  projectId: string,
  access: string,
  permission: string,
): Promise<DesignShareLink> {
  const shareAccess = requireShareAccess(access);
  const sharePermission = requireSharePermission(permission);
  const wire = shareWire(shareAccess, sharePermission);
  const reply = await postDesign(page, "UpdateSharing", {
    projectId,
    scope: wire.scope,
    linkPermission: wire.linkPermission,
  });
  const sharingField = reply["sharing"];
  let reportedAccess = shareAccess;
  let reportedPermission = sharePermission;

  if (isPlainObject(sharingField)) {
    const sharing = pickSharing(sharingField);

    reportedAccess = sharing.access;

    if (sharing.permission != null) {
      reportedPermission = sharing.permission;
    }
  }

  return {
    url: getDesignProjectUrl(projectId),
    access: reportedAccess,
    permission: reportedPermission,
  };
}

export function pickSharing(
  sharingFields: Record<string, unknown>,
): DesignSharing {
  const scope = pickStringField(sharingFields["scope"]);
  let access: DesignShareAccess = "private";

  if (scope == "SCOPE_ORG") {
    access = "workspace";
  }

  const wirePermission = pickStringField(sharingFields["linkPermission"]);
  let permission: DesignSharePermission | null = null;

  switch (wirePermission) {
    case "LINK_PERMISSION_VIEW":
      permission = "view";
      break;
    case "LINK_PERMISSION_COMMENT":
      permission = "comment";
      break;
    case "LINK_PERMISSION_EDIT":
      permission = "edit";
      break;
    default:
      permission = null;
  }

  return { access, permission };
}

function requireShareAccess(access: string): DesignShareAccess {
  switch (access) {
    case "private":
      return "private";
    case "workspace":
      return "workspace";
    default:
      throw new Error(
        `${DESIGN_LABEL}: unknown share access "${access}". Use private or workspace.`,
      );
  }
}

function requireSharePermission(permission: string): DesignSharePermission {
  switch (permission) {
    case "view":
      return "view";
    case "comment":
      return "comment";
    case "edit":
      return "edit";
    default:
      throw new Error(
        `${DESIGN_LABEL}: unknown share permission "${permission}". Use view, comment, or edit.`,
      );
  }
}

function shareWire(
  access: DesignShareAccess,
  permission: DesignSharePermission,
): DesignShareWire {
  let scope = "SCOPE_INVITED";

  if (access == "workspace") {
    scope = "SCOPE_ORG";
  }

  switch (permission) {
    case "view":
      return { scope, linkPermission: "LINK_PERMISSION_VIEW" };
    case "comment":
      return { scope, linkPermission: "LINK_PERMISSION_COMMENT" };
    case "edit":
      return { scope, linkPermission: "LINK_PERMISSION_EDIT" };
  }
}
