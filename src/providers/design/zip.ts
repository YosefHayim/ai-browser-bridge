// Downloads a whole Design project as one zip archive.

import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import {
  BASE64_ENCODING,
  DESIGN_HOME_URL,
  DESIGN_LABEL,
  getDesignOrganization,
  isClaudeHost,
} from "@/providers/design/service.ts";

interface DesignZipCall {
  projectId: string;
  organizationUuid: string;
}

interface DesignZipReply {
  status: number;
  fileBase64: string;
}

export async function downloadZip(
  page: ChromeTab,
  projectId: string,
  directory: string,
): Promise<string> {
  const pageUrl = page.url();

  if (isClaudeHost(pageUrl) == false) {
    await page.goto(DESIGN_HOME_URL);
  }

  const organizationUuid = await page.evaluate(getDesignOrganization);

  if (organizationUuid.length == 0) {
    throw new Error(
      `${DESIGN_LABEL}: no active organization — sign in at claude.ai in the bridge Chrome.`,
    );
  }

  const zipReply = await page.evaluate(downloadDesignZip, {
    projectId,
    organizationUuid,
  });
  const isZipFailure = zipReply.status < 200 || zipReply.status >= 300;

  if (isZipFailure) {
    throw new Error(
      `${DESIGN_LABEL} zip download failed (${zipReply.status}).`,
    );
  }

  const destinationFolder = resolve(directory);
  const archivePath = join(destinationFolder, `${basename(projectId)}.zip`);

  await mkdir(destinationFolder, { recursive: true });
  await writeFile(
    archivePath,
    Buffer.from(zipReply.fileBase64, BASE64_ENCODING),
  );

  return archivePath;
}

async function downloadDesignZip(call: DesignZipCall): Promise<DesignZipReply> {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const encodedProjectId = encodeURIComponent(call.projectId);
  const zipUrl = `https://claude.ai/design/v1/design/projects/${encodedProjectId}/download`;
  const reply = await fetch(zipUrl, {
    credentials: "include",
    headers: { "x-organization-uuid": call.organizationUuid },
  });
  const fileBytes = new Uint8Array(await reply.arrayBuffer());
  let binaryCharacters = "";
  let byteIndex = 0;

  while (byteIndex < fileBytes.length) {
    const fileByte = fileBytes[byteIndex] ?? 0;

    binaryCharacters += String.fromCharCode(fileByte);
    byteIndex += 1;
  }

  return { status: reply.status, fileBase64: btoa(binaryCharacters) };
}
