// Lists, uploads, deletes and downloads the files inside a Design project.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findPathInsideFolder } from "@/common/folder-path.ts";
import { assertProjectIdle, openProjectPage } from "@/providers/design/page.ts";
import {
  BASE64_ENCODING,
  DESIGN_LABEL,
  isPlainObject,
  pickStringField,
  postDesign,
} from "@/providers/design/service.ts";
import type {
  DesignFile,
  DesignRemovedFile,
  DesignStoredFile,
} from "@/providers/design/types.ts";

const MAX_FILE_PAGES = 50;
const FILE_LIST_DEPTH = 32;

const MIME_BY_EXTENSION: Record<string, string> = {
  ".css": "text/css",
  ".csv": "text/csv",
  ".gif": "image/gif",
  ".htm": "text/html",
  ".html": "text/html",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".webp": "image/webp",
};

export async function listFiles(
  page: ChromeTab,
  projectId: string,
): Promise<DesignFile[]> {
  return await listStoredFiles(page, projectId);
}

export async function putFiles(
  page: ChromeTab,
  projectId: string,
  filePaths: readonly string[],
): Promise<DesignStoredFile[]> {
  await openProjectPage(page, projectId);
  await assertProjectIdle(page, projectId);

  const uploads: Record<string, unknown>[] = [];

  for (const filePath of filePaths) {
    const fileBytes = await readFile(filePath);
    const projectPath = basename(filePath);

    uploads.push({
      path: projectPath,
      // WriteFiles names the file bytes field data.
      data: fileBytes.toString(BASE64_ENCODING),
      mimeType: pickMimeType(projectPath),
      encoding: BASE64_ENCODING,
    });
  }

  const reply = await postDesign(page, "WriteFiles", {
    projectId,
    files: uploads,
    deduplicate: false,
  });

  return pickStoredFiles(reply);
}

export async function deleteFiles(
  page: ChromeTab,
  projectId: string,
  filePaths: readonly string[],
): Promise<DesignRemovedFile[]> {
  await openProjectPage(page, projectId);
  await assertProjectIdle(page, projectId);

  const removed: DesignRemovedFile[] = [];

  for (const projectPath of filePaths) {
    const reply = await postDesign(page, "DeleteFile", {
      projectId,
      path: projectPath,
    });
    const deletedField = reply["deleted"];
    let deleted = 0;

    // Connect JSON omits a zero deleted count.
    if (typeof deletedField == "number" && Number.isFinite(deletedField)) {
      deleted = deletedField;
    }

    removed.push({ path: projectPath, deleted });
  }

  return removed;
}

export async function downloadFiles(
  page: ChromeTab,
  projectId: string,
  directory: string,
  filePaths?: readonly string[],
): Promise<string[]> {
  let requestedPaths: readonly string[] | null = null;

  if (filePaths != null && filePaths.length > 0) {
    requestedPaths = filePaths;
  }

  if (requestedPaths != null) {
    for (const projectPath of requestedPaths) {
      joinDownloadPath(directory, projectPath);
    }
  }

  let downloadPaths = requestedPaths;

  if (downloadPaths == null) {
    const files = await listStoredFiles(page, projectId);
    const storedPaths: string[] = [];

    for (const file of files) {
      if (file.kind != "file") {
        continue;
      }

      storedPaths.push(file.path);
    }

    downloadPaths = storedPaths;
  }

  const written: string[] = [];

  for (const projectPath of downloadPaths) {
    const target = joinDownloadPath(directory, projectPath);
    const reply = await postDesign(page, "GetFile", {
      projectId,
      path: projectPath,
      // GetFile names this flag raw so the bytes come back as base64.
      raw: true,
    });
    const fileBase64 = pickStringField(reply["content"]);

    if (fileBase64 == null) {
      throw new Error(
        `${DESIGN_LABEL} GetFile: unexpected reply shape (no file).`,
      );
    }

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(fileBase64, BASE64_ENCODING));
    written.push(target);
  }

  return written;
}

function pickMimeType(filePath: string): string {
  const extension = extname(filePath).toLowerCase();
  const mimeType = MIME_BY_EXTENSION[extension];

  if (mimeType == null) {
    return "application/octet-stream";
  }

  return mimeType;
}

function pickFileSize(sizeField: unknown): number | null {
  if (typeof sizeField == "number" && Number.isFinite(sizeField)) {
    return sizeField;
  }

  if (typeof sizeField != "string") {
    return null;
  }

  const parsedSize = Number(sizeField);

  if (Number.isFinite(parsedSize) == false) {
    return null;
  }

  return parsedSize;
}

function pickDesignFile(fileFields: Record<string, unknown>): DesignFile {
  const path = pickStringField(fileFields["path"]);

  if (path == null || path.length == 0) {
    throw new Error(
      `${DESIGN_LABEL} ListFiles: unexpected reply shape (no path).`,
    );
  }

  const kindWords = pickStringField(fileFields["type"]);
  let kind = "file";

  // An omitted type is a file. Connect JSON leaves the default off the reply.
  if (kindWords != null && kindWords.length > 0) {
    kind = kindWords;
  }

  return {
    path,
    kind,
    size: pickFileSize(fileFields["size"]),
    mimeType: pickStringField(fileFields["contentType"]),
    updatedAt: pickStringField(fileFields["updatedAt"]),
  };
}

async function listStoredFiles(
  page: ChromeTab,
  projectId: string,
): Promise<DesignFile[]> {
  const files: DesignFile[] = [];
  let pageCount = 0;
  let pageLength = 0;

  while (pageCount < MAX_FILE_PAGES) {
    pageCount += 1;

    const reply = await postDesign(page, "ListFiles", {
      projectId,
      depth: FILE_LIST_DEPTH,
      offset: files.length,
    });
    const listed = reply["entries"];

    if (listed != null && Array.isArray(listed) == false) {
      throw new Error(`${DESIGN_LABEL} ListFiles: unexpected reply shape.`);
    }

    pageLength = 0;

    if (Array.isArray(listed)) {
      for (const listedFile of listed) {
        if (isPlainObject(listedFile) == false) {
          throw new Error(`${DESIGN_LABEL} ListFiles: unexpected reply shape.`);
        }

        files.push(pickDesignFile(listedFile));
        pageLength += 1;
      }
    }

    if (pageLength == 0) {
      return files;
    }

    const totalField = reply["total"];

    if (typeof totalField == "number" && Number.isFinite(totalField)) {
      if (files.length >= totalField) {
        return files;
      }
    }
  }

  throw new Error(
    `${DESIGN_LABEL} ListFiles had more than ${MAX_FILE_PAGES} pages.`,
  );
}

function pickStoredFiles(reply: Record<string, unknown>): DesignStoredFile[] {
  const listed = reply["files"];
  const stored: DesignStoredFile[] = [];

  if (Array.isArray(listed) == false) {
    throw new Error(`${DESIGN_LABEL} WriteFiles: unexpected reply shape.`);
  }

  for (const listedFile of listed) {
    if (isPlainObject(listedFile) == false) {
      throw new Error(`${DESIGN_LABEL} WriteFiles: unexpected reply shape.`);
    }

    const path = pickStringField(listedFile["path"]);

    if (path == null || path.length == 0) {
      throw new Error(
        `${DESIGN_LABEL} WriteFiles: unexpected reply shape (no path).`,
      );
    }

    stored.push({
      path,
      version: pickStringField(listedFile["version"]),
    });
  }

  return stored;
}

function joinDownloadPath(directory: string, projectPath: string): string {
  const target = findPathInsideFolder(directory, projectPath);

  if (target != null) {
    return target;
  }

  throw new Error(
    `${DESIGN_LABEL} file path escapes the download folder: ${projectPath}`,
  );
}
