// Copies the Chrome address a command asked for.
// An empty address means the shared bridge Chrome.

import type { HoldAddress } from "@/chrome-hold/hold-call.ts";

export function pickHoldAddress(
  settings: HoldAddress,
  provider?: string,
): HoldAddress {
  const address: HoldAddress = {};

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
