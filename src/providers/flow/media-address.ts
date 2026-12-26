// Names and ids read from Flow web addresses and file paths.

import { basename } from "node:path";

const labelPrefixLength = 12;

export const FLOW_HOME_URL = "https://flow.google.com/";

export function parseFlowName(address: string): string {
  const studioAddress = new URL(address);
  const pathNames = studioAddress.pathname.split("/");
  let flowName = "";

  for (const pathName of pathNames) {
    if (pathName.length == 0) {
      continue;
    }

    flowName = pathName;
  }

  if (flowName.length == 0) {
    const hostName = studioAddress.hostname.split(".")[0];

    if (hostName != null && hostName.length > 0) {
      flowName = hostName;
    }
  }

  if (flowName.length == 0) {
    throw new Error(`No Flow studio matches ${address}.`);
  }

  return flowName;
}

export function capitalizeFlowName(flowName: string): string {
  const firstLetter = flowName.slice(0, 1).toUpperCase();
  const remainingLetters = flowName.slice(1).toLowerCase();

  return `${firstLetter}${remainingLetters}`;
}

export function parseClipId(mediaUrl: string): string {
  const parsedMediaUrl = new URL(mediaUrl, "https://flow.google.com/");
  // A redirect url names the media. Example: "?name=abc-123" -> "abc-123".
  const clipName = parsedMediaUrl.searchParams.get("name");
  const hasClipName = clipName != null && clipName.length > 0;

  if (hasClipName) {
    return clipName;
  }

  // Library stills use this path. Example: "/asb/abc" -> "abc".
  const pathParts = parsedMediaUrl.pathname.split("/");
  const libraryIndex = pathParts.indexOf("asb");

  if (libraryIndex < 0) {
    return "";
  }

  const libraryId = pathParts[libraryIndex + 1];

  if (libraryId == null) {
    return "";
  }

  return decodeURIComponent(libraryId);
}

export function clipAddress(mediaUrl: string, clipId: string): string {
  if (mediaUrl.includes("/asb/")) {
    return new URL(mediaUrl, "https://flow.google.com/").href;
  }

  return createClipUrl(clipId);
}

export function createClipUrl(clipId: string): string {
  const encodedId = encodeURIComponent(clipId);

  return `https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=${encodedId}`;
}

// Reads the project id from a Flow project link.
// Example: "/project/abc/edit/def" -> "abc".
export function parseProjectId(href: string): string {
  const projectPath = new URL(href, "https://labs.google/").pathname;
  const pathParts = projectPath.split("/");
  const projectIndex = pathParts.indexOf("project");

  if (projectIndex < 0) {
    return "";
  }

  const projectId = pathParts[projectIndex + 1];

  if (projectId == null) {
    return "";
  }

  return projectId;
}

export function getShortUploadName(imagePath: string): string {
  const fileName = basename(imagePath);
  const dot = fileName.lastIndexOf(".");
  let stem = fileName;

  if (dot > 0) {
    stem = fileName.slice(0, dot);
  }

  return stem.slice(0, labelPrefixLength);
}
