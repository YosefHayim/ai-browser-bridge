// Stops a command from sending a secret file to a chat site by mistake.
// A prompt from an agent, or text an agent read on a page, could ask for ~/.ssh/id_rsa.

import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { findPathInsideFolder } from "./folder-path.ts";

// Folders under home that hold keys, tokens, or signed-in sessions.
const secretFolders = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".kube",
  ".docker",
  join(".config", "gcloud"),
  join(".config", "gh"),
  join(".config", "google-chrome"),
  join("Library", "Keychains"),
  join("Library", "Application Support", "Google", "Chrome"),
  ".ai-browser-bridge",
];

// File names that hold credentials wherever they are.
const secretFileNames = [
  ".npmrc",
  ".netrc",
  ".pgpass",
  ".pypirc",
  ".envrc",
  ".git-credentials",
  "credentials",
];
const secretNameStarts = ["id_rsa", "id_ed25519", "id_ecdsa", "id_dsa"];
const secretNameEnds = [".pem", ".key", ".p12", ".pfx", ".kdbx", ".env"];

export function isSecretFilePath(
  filePath: string,
  home: string = homedir(),
): boolean {
  let absolutePath = resolve(filePath);
  let comparedHome = home;
  // macOS and Windows disks usually ignore letter case, so ~/.AWS is ~/.aws there.
  const isCaseIgnored =
    process.platform == "darwin" || process.platform == "win32";

  if (isCaseIgnored) {
    absolutePath = absolutePath.toLowerCase();
    comparedHome = home.toLowerCase();
  }

  for (const secretFolder of secretFolders) {
    let comparedFolder = join(comparedHome, secretFolder);

    if (isCaseIgnored) {
      comparedFolder = comparedFolder.toLowerCase();
    }

    const insideSecretFolder = findPathInsideFolder(
      comparedFolder,
      absolutePath,
    );

    if (insideSecretFolder != null) {
      return true;
    }
  }

  const fileName = basename(absolutePath).toLowerCase();
  const isEnvFile = fileName == ".env" || fileName.startsWith(".env.");

  if (isEnvFile) {
    return true;
  }

  if (secretFileNames.includes(fileName)) {
    return true;
  }

  for (const nameStart of secretNameStarts) {
    if (fileName.startsWith(nameStart)) {
      return true;
    }
  }

  for (const nameEnd of secretNameEnds) {
    if (fileName.endsWith(nameEnd)) {
      return true;
    }
  }

  return false;
}

// Checks the path as given and the file a link points to, so a link named
// notes.txt that points at ~/.ssh/id_rsa is refused too.
export async function refuseSecretFiles(
  filePaths: readonly string[],
  isSecretFileAllowed: boolean,
): Promise<void> {
  if (isSecretFileAllowed) {
    return;
  }

  for (const filePath of filePaths) {
    const linkedPath = await findLinkedPath(filePath);
    const isGivenPathSecret = isSecretFilePath(filePath);
    const isLinkedPathSecret =
      linkedPath != null && isSecretFilePath(linkedPath);

    if (isGivenPathSecret || isLinkedPathSecret) {
      throw new Error(
        `Refused to send ${filePath}: it looks like a key, token, or credentials file. Pass --allow-secret-file to send it anyway.`,
      );
    }
  }
}

// A missing file has no link to follow; the attach step reports it as not found.
async function findLinkedPath(filePath: string): Promise<string | null> {
  try {
    return await realpath(filePath);
  } catch {
    return null;
  }
}
