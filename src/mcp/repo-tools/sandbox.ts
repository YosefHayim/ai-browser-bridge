// Keeps repo tool paths inside the target repo.
// A path that escapes through a symlink is rejected.

import { realpath } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { isMissingFile } from "@/common/is-missing-file.ts";

export async function findSafePath(
  repoRoot: string,
  requestedPath: string,
): Promise<string> {
  const isAbsolutePath = isAbsolute(requestedPath);

  if (isAbsolutePath) {
    throw new Error(`Path must be repo-relative: ${requestedPath}`);
  }

  const root = await realpath(repoRoot);
  const candidate = await findRealPath(resolve(root, requestedPath));
  const isEscape = isOutsideRepo(root, candidate);

  if (isEscape) throw new Error(`Path escapes Target repo: ${requestedPath}`);

  return candidate;
}

async function findRealPath(candidate: string): Promise<string> {
  try {
    return await realpath(candidate);
  } catch (error) {
    const isMissing = isMissingFile(error);

    if (isMissing == false) throw error;

    const parent = await realpath(dirname(candidate));

    return join(parent, basename(candidate));
  }
}

function isOutsideRepo(root: string, candidate: string): boolean {
  const relativePath = relative(root, candidate);
  const isParent = relativePath == "..";

  if (isParent) return true;

  const startsWithParent = relativePath.startsWith(`..${sep}`);

  if (startsWithParent) return true;

  return isAbsolute(relativePath);
}
