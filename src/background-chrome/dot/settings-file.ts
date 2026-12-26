// The settings of the queue as a whole, and how their saved file is read back.

import type { ChromeAddress } from "@/background-chrome/call.ts";
import { isLoopbackCdpUrl, isPortNumber } from "@/browser/cdp-address.ts";
import { readOwnField } from "@/common/own-field.ts";

export const settingsFileName = "queue.json";
export const unreadableSettingsReason =
  "Dot queue paused: queue settings file unreadable. Run bridge dot resume to start again.";

// The queue as a whole. The runner sends the next task only when the queue is
// not paused and the pause between tasks is over.
export interface DotQueueSettings {
  isPaused: boolean;
  pauseReason: string | null;
  nextSendAt: number | null;
  // The Chrome the tasks were added for.
  address: ChromeAddress;
}

export function parseDotQueueSettings(
  fileWords: string,
): DotQueueSettings | null {
  let settingsFields: unknown;

  try {
    settingsFields = JSON.parse(fileWords);
  } catch {
    return null;
  }

  const isPaused = readOwnField(settingsFields, "isPaused");
  const pauseReason = readOwnField(settingsFields, "pauseReason");
  const nextSendAt = readOwnField(settingsFields, "nextSendAt");
  const address = parseAddress(readOwnField(settingsFields, "address"));

  if (typeof isPaused != "boolean") {
    return null;
  }

  if (address == null) {
    return null;
  }

  const settings: DotQueueSettings = {
    isPaused,
    pauseReason: null,
    nextSendAt: null,
    address,
  };

  if (typeof pauseReason == "string") {
    settings.pauseReason = pauseReason;
  }

  if (typeof nextSendAt == "number" && Number.isFinite(nextSendAt)) {
    settings.nextSendAt = nextSendAt;
  }

  return settings;
}

// The same checks the background process applies to an address in a call, so a
// file someone edited cannot point the background process at a Chrome that is
// not on this computer.
function parseAddress(addressFields: unknown): ChromeAddress | null {
  const cdpUrl = readOwnField(addressFields, "cdpUrl");
  const debugPort = readOwnField(addressFields, "debugPort");
  const provider = readOwnField(addressFields, "provider");
  const address: ChromeAddress = {};

  if (typeof addressFields != "object" || addressFields == null) {
    return null;
  }

  if (cdpUrl != null) {
    const isCdpUrlLocal = typeof cdpUrl == "string" && isLoopbackCdpUrl(cdpUrl);

    if (isCdpUrlLocal == false) {
      return null;
    }

    address.cdpUrl = cdpUrl;
  }

  if (debugPort != null) {
    const isPort = typeof debugPort == "number" && isPortNumber(debugPort);

    if (isPort == false) {
      return null;
    }

    address.debugPort = debugPort;
  }

  if (typeof provider == "string") {
    address.provider = provider;
  }

  return address;
}
