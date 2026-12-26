// Checks the addresses the bridge uses to reach Chrome's debugging port.
// The bridge drives a signed-in browser, so it only talks to Chrome on this computer.

const highestPort = 65535;

export function isPortNumber(candidate: number): boolean {
  const isWholeNumber = Number.isInteger(candidate);

  if (isWholeNumber == false) {
    return false;
  }

  return candidate >= 1 && candidate <= highestPort;
}

// Accepts http, https, ws, and wss addresses on 127.0.0.1, localhost, or [::1].
// Another host would send the signed-in session's control across the network.
export function isLoopbackCdpUrl(candidate: string): boolean {
  if (URL.canParse(candidate) == false) {
    return false;
  }

  const address = new URL(candidate);
  const isKnownProtocol =
    address.protocol == "http:" ||
    address.protocol == "https:" ||
    address.protocol == "ws:" ||
    address.protocol == "wss:";
  const isLoopbackHost =
    address.hostname == "127.0.0.1" ||
    address.hostname == "localhost" ||
    address.hostname == "[::1]";
  const hasSignInParts =
    address.username.length > 0 || address.password.length > 0;

  return isKnownProtocol && isLoopbackHost && hasSignInParts == false;
}
