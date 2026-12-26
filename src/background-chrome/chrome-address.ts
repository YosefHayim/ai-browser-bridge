// Copies the Chrome address a command asked for.
// An empty address means the shared bridge Chrome.

import type { ChromeAddress } from "@/background-chrome/call.ts";

export function pickChromeAddress(
  settings: ChromeAddress,
  provider?: string,
): ChromeAddress {
  const address: ChromeAddress = {};

  if (settings.cdpUrl != null) {
    address.cdpUrl = settings.cdpUrl;
  }

  if (settings.debugPort != null) {
    address.debugPort = settings.debugPort;
  }

  const isProviderNamed = provider != null && provider.length > 0;

  if (isProviderNamed) {
    address.provider = provider;
  }

  return address;
}
