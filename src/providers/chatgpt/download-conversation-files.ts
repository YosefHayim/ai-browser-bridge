// Saves image files from one ChatGPT conversation into a directory the caller passes.
// Each image id comes from the conversation. The bytes come from ChatGPT's download link.
// A separate wait counts generated images on the page until the requested number is showing.

import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findPathInsideFolder } from "@/common/folder-path.ts";
import { saveAsNewFile } from "@/common/save-as-new-file.ts";
import { getChatGpt, getHttpKind } from "./chatgpt-api.ts";
import { getConversationFields } from "./conversation-http.ts";
import {
  isImageAssetPart,
  parseMessageFields,
  parseStringField,
} from "./message-fields.ts";

// Which chat to read, where to save, and, when given, which images only.
export interface ConversationFilesRequest {
  conversationId: string;
  directory: string;
  attachmentIds?: readonly string[];
}

export interface SavedConversationFile {
  id: string;
  filePath: string;
}

interface ConversationFile {
  id: string;
  fileId: string;
}

interface PendingConversationFile {
  createTime: number;
  speaker: string;
  fileId: string;
}

interface FetchedConversationFile {
  id: string;
  fileBytes: Buffer;
}

// Image generation can pause between tiles. Main stops that wait after 45 seconds.
const generatedImageWaitMilliseconds = 45_000;
const generatedImagePollMilliseconds = 250;

export async function downloadConversationFiles(
  page: ChromeTab,
  filesRequest: ConversationFilesRequest,
): Promise<SavedConversationFile[]> {
  const conversationId = filesRequest.conversationId;
  const folder = filesRequest.directory.trim();

  if (folder.length == 0) {
    throw new Error("Conversation files need a directory.");
  }

  const conversationFields = await getConversationFields(
    page,
    conversationId,
    "file lookup",
  );
  const chosen = chooseConversationFiles(
    listConversationFiles(conversationFields),
    filesRequest.attachmentIds,
  );

  if (chosen.length == 0) {
    return [];
  }

  await mkdir(folder, { recursive: true });

  // Every file is fetched before the first one is saved. A retry after a failed
  // fetch then leaves no extra copies behind.
  const fetchedFiles: FetchedConversationFile[] = [];

  for (const conversationFile of chosen) {
    const fetchedFile = await fetchFileBytes(
      page,
      conversationId,
      conversationFile,
    );

    fetchedFiles.push(fetchedFile);
  }

  const savedFiles: SavedConversationFile[] = [];

  for (const fetchedFile of fetchedFiles) {
    const savedFile = await saveConversationFile(folder, fetchedFile);

    savedFiles.push(savedFile);
  }

  return savedFiles;
}

export async function waitForGeneratedImages(
  page: ChromeTab,
  imageCount: number,
): Promise<void> {
  const deadline = Date.now() + generatedImageWaitMilliseconds;

  while (Date.now() < deadline) {
    const shown = await page.evaluate(listGeneratedImageLabels);

    if (shown == "missing" || Array.isArray(shown) == false) {
      throw new Error("Could not find generated images on this ChatGPT page.");
    }

    if (shown.length >= imageCount) {
      return;
    }

    await setTimeout(generatedImagePollMilliseconds);
  }

  throw new Error(
    `Timed out waiting for ${imageCount} generated images on this ChatGPT page.`,
  );
}

function chooseConversationFiles(
  discovered: readonly ConversationFile[],
  attachmentIds: readonly string[] | undefined,
): ConversationFile[] {
  if (attachmentIds == null) {
    return [...discovered];
  }

  const chosen: ConversationFile[] = [];

  for (const attachmentId of attachmentIds) {
    const conversationFile = findConversationFile(discovered, attachmentId);

    if (conversationFile == null) {
      throw new Error(`Attachment not found: ${attachmentId}`);
    }

    chosen.push(conversationFile);
  }

  return chosen;
}

function findConversationFile(
  discovered: readonly ConversationFile[],
  attachmentId: string,
): ConversationFile | undefined {
  for (const conversationFile of discovered) {
    if (conversationFile.id == attachmentId) {
      return conversationFile;
    }
  }

  return undefined;
}

async function fetchFileBytes(
  page: ChromeTab,
  conversationId: string,
  conversationFile: ConversationFile,
): Promise<FetchedConversationFile> {
  const apiPath = createFileDownloadPath(
    conversationId,
    conversationFile.fileId,
  );
  const downloadFields = await getChatFields(page, apiPath, "file download");
  const downloadUrl = parseStringField(downloadFields["download_url"]);

  if (downloadUrl == null || downloadUrl.length == 0) {
    throw new Error(
      `ChatGPT returned no download link for file ${conversationFile.fileId}`,
    );
  }

  const isWebLink =
    downloadUrl.startsWith("https://") || downloadUrl.startsWith("http://");

  if (isWebLink == false) {
    throw new Error(
      `ChatGPT returned an unusable download link for file ${conversationFile.fileId}`,
    );
  }

  const byteNumbers = await page.evaluate(fetchConversationFile, downloadUrl);

  if (Array.isArray(byteNumbers) == false) {
    throw new Error(
      `ChatGPT returned no bytes for file ${conversationFile.fileId}`,
    );
  }

  return { id: conversationFile.id, fileBytes: Buffer.from(byteNumbers) };
}

async function saveConversationFile(
  folder: string,
  fetchedFile: FetchedConversationFile,
): Promise<SavedConversationFile> {
  const extension = detectFileExtension(fetchedFile.fileBytes);
  const fileName = `${fetchedFile.id}${extension}`;
  const wantedPath = requireConversationFilePath(folder, fileName);
  const filePath = await saveAsNewFile(
    wantedPath,
    async function writeImage(freePath) {
      await writeFile(freePath, fetchedFile.fileBytes);
    },
  );

  return { id: fetchedFile.id, filePath };
}

// ChatGPT serves images as PNG, JPEG, WebP or GIF. The first bytes say which.
export function detectFileExtension(fileBytes: Buffer): string {
  const firstFour = fileBytes.toString("latin1", 0, 4);
  const isPng =
    fileBytes[0] == 0x89 && fileBytes.toString("latin1", 1, 4) == "PNG";

  if (isPng) {
    return ".png";
  }

  const isJpeg =
    fileBytes[0] == 0xff && fileBytes[1] == 0xd8 && fileBytes[2] == 0xff;

  if (isJpeg) {
    return ".jpg";
  }

  const isWebp =
    firstFour == "RIFF" && fileBytes.toString("latin1", 8, 12) == "WEBP";

  if (isWebp) {
    return ".webp";
  }

  const isGif = firstFour == "GIF8";

  if (isGif) {
    return ".gif";
  }

  return ".bin";
}

function createFileDownloadPath(
  conversationId: string,
  fileId: string,
): string {
  const encodedFileId = encodeURIComponent(fileId);
  const encodedConversationId = encodeURIComponent(conversationId);

  return (
    `/backend-api/files/download/${encodedFileId}` +
    `?conversation_id=${encodedConversationId}&inline=false`
  );
}

function requireConversationFilePath(folder: string, fileName: string): string {
  const filePath = findPathInsideFolder(folder, fileName);

  if (filePath == null) {
    throw new Error(`Invalid conversation file name: ${fileName}`);
  }

  return filePath;
}

async function getChatFields(
  page: ChromeTab,
  apiPath: string,
  label: string,
): Promise<Record<string, unknown>> {
  const http = await getChatGpt(page, apiPath);
  const httpKind = getHttpKind(http.status);

  if (httpKind == "rate-limited") {
    throw new Error(`ChatGPT rate-limited the ${label} (HTTP 429).`);
  }

  if (httpKind != "ok") {
    throw new Error(`ChatGPT ${label} failed with HTTP ${http.status}.`);
  }

  return parseMessageFields(http.bodyText, `ChatGPT ${label}`);
}

function listConversationFiles(
  conversationFields: Record<string, unknown>,
): ConversationFile[] {
  const mappingFields = conversationFields["mapping"];

  if (
    typeof mappingFields != "object" ||
    mappingFields == null ||
    Array.isArray(mappingFields)
  ) {
    throw new Error("ChatGPT conversation did not include messages.");
  }

  const pendingFiles: PendingConversationFile[] = [];

  for (const nodeFields of Object.values(mappingFields)) {
    for (const pendingFile of listImagePointers(nodeFields)) {
      pendingFiles.push(pendingFile);
    }
  }

  pendingFiles.sort(function compareCreateTime(first, second) {
    return first.createTime - second.createTime;
  });

  return numberConversationFiles(pendingFiles);
}

function numberConversationFiles(
  pendingFiles: readonly PendingConversationFile[],
): ConversationFile[] {
  const conversationFiles: ConversationFile[] = [];
  let userImageCount = 0;
  let assistantImageCount = 0;
  let fileLabel = "";

  for (const pendingFile of pendingFiles) {
    if (pendingFile.speaker == "user") {
      userImageCount += 1;
      fileLabel = `user-image-${userImageCount}`;
    } else {
      assistantImageCount += 1;
      fileLabel = `image-${assistantImageCount}`;
    }

    conversationFiles.push({ id: fileLabel, fileId: pendingFile.fileId });
  }

  return conversationFiles;
}

function listImagePointers(nodeFields: unknown): PendingConversationFile[] {
  if (
    typeof nodeFields != "object" ||
    nodeFields == null ||
    Array.isArray(nodeFields)
  ) {
    return [];
  }

  const messageFields = Reflect.get(nodeFields, "message");

  if (
    typeof messageFields != "object" ||
    messageFields == null ||
    Array.isArray(messageFields)
  ) {
    return [];
  }

  const partsField = Reflect.get(messageFields, "content");

  if (
    typeof partsField != "object" ||
    partsField == null ||
    Array.isArray(partsField)
  ) {
    return [];
  }

  const listedParts = Reflect.get(partsField, "parts");

  if (Array.isArray(listedParts) == false) {
    return [];
  }

  const createTime = parseCreateTime(messageFields);
  const speaker = parseSpeaker(messageFields);
  const pendingFiles: PendingConversationFile[] = [];

  for (const partFields of listedParts) {
    const fileId = parseImageFileId(partFields);

    if (fileId == null) {
      continue;
    }

    pendingFiles.push({ createTime, speaker, fileId });
  }

  return pendingFiles;
}

function parseCreateTime(messageFields: object): number {
  const createTime = Reflect.get(messageFields, "create_time");

  if (typeof createTime != "number") {
    return 0;
  }

  return createTime;
}

function parseSpeaker(messageFields: object): string {
  const authorFields = Reflect.get(messageFields, "author");

  if (
    typeof authorFields != "object" ||
    authorFields == null ||
    Array.isArray(authorFields)
  ) {
    return "assistant";
  }

  const speaker = parseStringField(Reflect.get(authorFields, "role"));

  if (speaker == "user") {
    return "user";
  }

  return "assistant";
}

function parseImageFileId(partFields: unknown): string | undefined {
  if (typeof partFields != "object" || partFields == null) {
    return undefined;
  }

  if (isImageAssetPart(partFields) == false) {
    return undefined;
  }

  const assetPointer = parseStringField(
    Reflect.get(partFields, "asset_pointer"),
  );

  if (assetPointer == null) {
    throw new Error("ChatGPT image pointer has an unknown scheme.");
  }

  return parseFileId(assetPointer);
}

function parseFileId(assetPointer: string): string {
  // file-service://file-abc and sediment://file-abc both give file-abc.
  const knownSchemes = ["file-service://", "sediment://"];

  for (const scheme of knownSchemes) {
    if (assetPointer.startsWith(scheme) == false) {
      continue;
    }

    const fileId = assetPointer.slice(scheme.length);
    const hasFileId = fileId.length > 0;

    if (hasFileId) {
      return fileId;
    }
  }

  throw new Error("ChatGPT image pointer has an unknown scheme.");
}

async function fetchConversationFile(downloadUrl: string): Promise<number[]> {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const fileReply = await fetch(downloadUrl);

  if (fileReply.ok == false) {
    throw new Error(
      `ChatGPT file download failed with HTTP ${fileReply.status}`,
    );
  }

  const fileBuffer = await fileReply.arrayBuffer();

  return Array.from(new Uint8Array(fileBuffer));
}

function listGeneratedImageLabels(): string[] | "missing" {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  // The thumbnail strip lists every generated image once. A lone preview uses the estuary image.
  const pageElement = document.body;

  if (pageElement == null) {
    return "missing";
  }

  const strip = document.querySelector(
    '[role="group"][aria-label="Generated images"]',
  );
  let imageNodes: Element[] = [];

  if (strip != null) {
    imageNodes = Array.from(strip.querySelectorAll("img"));
  } else {
    imageNodes = Array.from(
      document.querySelectorAll(
        'img[src*="/backend-api/estuary/content"], img[alt^="Generated image" i]',
      ),
    );
  }

  const labels: string[] = [];
  let label = "";

  for (const imageNode of imageNodes) {
    label = imageNode.getAttribute("alt") ?? "";

    if (label.length == 0) {
      label = imageNode.getAttribute("src") ?? "";
    }

    if (label.length == 0) {
      continue;
    }

    labels.push(label);
  }

  return labels;
}
