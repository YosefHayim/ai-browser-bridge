// Lists, renames, deletes, reuses and downloads Flow clips, and adds them to a scene.

import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { findPathInsideFolder } from "@/common/folder-path.ts";
import { saveAsNewFile } from "@/common/save-as-new-file.ts";
import {
  clickFlowControl,
  clickFlowDelete,
  listShownClipIds,
  openClipMenu,
  submitFlowRename,
  waitForClipToLeave,
} from "./controls.ts";
import {
  clipAddress,
  createClipUrl,
  parseClipId,
  parseProjectId,
} from "./media-address.ts";
import {
  FLOW_LIBRARY_WAIT_MILLISECONDS,
  openFirstProject,
} from "./projects.ts";

export interface FlowClip {
  id: string;
  url: string;
  index: number;
}

interface FlowClipFile {
  status: number;
  fileBase64: string;
}

export async function listClips(page: ChromeTab): Promise<FlowClip[]> {
  const startedAddress = page.url();
  let mediaUrls = await page.evaluate(listClipMediaUrls);
  let hasOpenedFirstProject = false;

  if (mediaUrls == null && page.url().includes("flow.google.com")) {
    const deadline = Date.now() + FLOW_LIBRARY_WAIT_MILLISECONDS;

    while (mediaUrls == null && Date.now() < deadline) {
      if (
        hasOpenedFirstProject == false &&
        page.url().includes("/project/") == false
      ) {
        hasOpenedFirstProject = await openFirstProject(page);
      }

      await setTimeout(300);
      mediaUrls = await page.evaluate(listClipMediaUrls);
    }
  }

  if (mediaUrls == null && hasOpenedFirstProject == false) {
    hasOpenedFirstProject = await openFirstProject(page);

    if (hasOpenedFirstProject) {
      mediaUrls = await page.evaluate(listClipMediaUrls);
    }
  }

  if (mediaUrls == null) {
    if (hasOpenedFirstProject) {
      await page.goto(startedAddress);
    }

    throw new Error("Flow clip list is missing.");
  }

  const clips: FlowClip[] = [];
  const seenIds = new Set<string>();
  let mediaIndex = 0;

  for (const mediaUrl of mediaUrls) {
    const clipId = parseClipId(mediaUrl);
    const isDuplicate = seenIds.has(clipId);
    const isSkipped = clipId.length == 0 || isDuplicate;

    if (isSkipped == false) {
      seenIds.add(clipId);
      clips.push({
        id: clipId,
        url: clipAddress(mediaUrl, clipId),
        index: mediaIndex,
      });
    }

    mediaIndex += 1;
  }

  if (hasOpenedFirstProject) {
    await page.goto(startedAddress);
  }

  return clips;
}

export async function downloadClips(
  page: ChromeTab,
  directory: string,
  clipId?: string,
): Promise<string[]> {
  const clips = await listClips(page);
  const clipIds: string[] = [];

  if (clipId != null && clipId.length > 0) {
    clipIds.push(clipId);
  } else {
    for (const clip of clips) {
      clipIds.push(clip.id);
    }
  }

  const savedPaths: string[] = [];
  const failures: string[] = [];
  let status = 0;
  let fileBase64 = "";

  for (const downloadingId of clipIds) {
    const clipUrl = createClipUrl(downloadingId);
    const clipFile = await page.evaluate(getClipFile, clipUrl);

    status = 0;
    fileBase64 = "";

    if (clipFile != null) {
      status = clipFile.status;
      fileBase64 = clipFile.fileBase64;
    }

    const isStatusFailed = status < 200 || status >= 300;
    const isFileEmpty = fileBase64.length == 0;

    if (clipFile == null || isStatusFailed || isFileEmpty) {
      failures.push(
        `Flow clip download failed (${status}) for ${downloadingId}`,
      );
      continue;
    }

    // The clip id comes from a page address, so it must not name a path outside the folder.
    const wantedPath = findPathInsideFolder(directory, `${downloadingId}.mp4`);

    if (wantedPath == null) {
      failures.push(`Flow clip id is not a safe file name: ${downloadingId}`);
      continue;
    }

    await mkdir(directory, { recursive: true });

    const clipBytes = Buffer.from(fileBase64, "base64");
    const savedPath = await saveAsNewFile(
      wantedPath,
      async function writeClip(freePath) {
        await writeFile(freePath, clipBytes);
      },
    );

    savedPaths.push(savedPath);
  }

  if (failures.length == 1) {
    const onlyFailure = failures[0];

    if (onlyFailure != null) {
      throw new Error(onlyFailure);
    }
  }

  if (failures.length > 1) {
    throw new Error("Some downloads failed.");
  }

  return savedPaths;
}

export async function renameClip(
  page: ChromeTab,
  clipId: string,
  nextName: string,
): Promise<void> {
  await openClipMenu(page, clipId);
  await clickFlowControl(page, "Rename");
  await submitFlowRename(page, nextName);
}

export async function deleteClip(
  page: ChromeTab,
  clipId: string,
): Promise<void> {
  const projectId = parseProjectId(page.url());
  const earlierClipIds = await listShownClipIds(page);
  const otherClipIds = earlierClipIds.filter(
    function isOtherClip(earlierClipId) {
      return earlierClipId != clipId;
    },
  );

  await openClipMenu(page, clipId);
  await clickFlowDelete(page, "Move to trash");

  const isClipGone = await waitForClipToLeave(page, {
    clipId,
    otherClipIds,
    projectId,
  });

  if (isClipGone == false) {
    throw new Error(
      `Flow did not confirm that the clip ${clipId} was deleted. Look in Flow before you repeat it.`,
    );
  }
}

export async function addClipToScene(
  page: ChromeTab,
  clipId: string,
): Promise<void> {
  await openClipMenu(page, clipId);
  await clickFlowControl(page, "Add to scene");
}

export async function reuseClip(
  page: ChromeTab,
  clipId: string,
): Promise<void> {
  await openClipMenu(page, clipId);
  await clickFlowControl(page, "Add to prompt");
}

export function listClipMediaUrls(): string[] | null {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const editor = document.querySelector('[data-slate-editor="true"]');
  const videos = document.querySelectorAll("video");
  const mediaUrls: string[] = [];
  let videoUrl = "";

  // The media library shows clips as images, not only as video tags.
  for (const image of document.querySelectorAll("img")) {
    videoUrl = image.getAttribute("src") ?? "";

    const isLibraryClip = videoUrl.includes("/asb/");
    const isRedirectClip = videoUrl.includes("getMediaUrlRedirect");

    if (isLibraryClip == false && isRedirectClip == false) {
      continue;
    }

    mediaUrls.push(videoUrl);
  }

  if (mediaUrls.length > 0) {
    return mediaUrls;
  }

  const isStudioMissing = editor == null && videos.length == 0;

  if (isStudioMissing) {
    return null;
  }

  for (const video of videos) {
    videoUrl = video.getAttribute("src") ?? "";

    if (videoUrl.length == 0) {
      const mediaFile = video.querySelector("source");

      if (mediaFile != null) {
        videoUrl = mediaFile.getAttribute("src") ?? "";
      }
    }

    mediaUrls.push(videoUrl);
  }

  return mediaUrls;
}

async function getClipFile(clipUrl: string): Promise<FlowClipFile> {
  // Playwright serializes this function into the page, where tsx's __name helper is unavailable.
  // Keep every helper inline so no nested named function is rewritten during bundling.
  const clipReply = await fetch(clipUrl);
  const status = clipReply.status;

  if (clipReply.ok == false) {
    return { status, fileBase64: "" };
  }

  const clipBuffer = await clipReply.arrayBuffer();
  const clipBytes = new Uint8Array(clipBuffer);
  let binary = "";

  for (const byte of clipBytes) {
    binary += String.fromCharCode(byte);
  }

  return { status, fileBase64: btoa(binary) };
}
