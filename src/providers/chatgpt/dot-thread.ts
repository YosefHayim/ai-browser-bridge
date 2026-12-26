// Reads Dot's page. Dot is ChatGPT's one ongoing thread, shown at /dots/<id>.
// The messages and the end of a turn come from ChatGPT's backend in dot-room.ts
// and dot-live-state.ts. This file keeps what only the page can tell: the id in
// the sidebar, the message box and Send button the bridge types into, and a
// human check that stops the page.

export const DOT_COMPOSER_SELECTOR =
  'div[contenteditable="true"][aria-label="Message"]';
export const DOT_SEND_SELECTOR = 'button[aria-label="Send"]';

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
// The sidebar lists Dot as "builtin:orbit:<id>". Dot's page is /dots/<id>.
export function getDotPageId(): string {
  const dotButton = document.querySelector(
    '[data-sidebar-destination^="builtin:orbit:"]',
  );

  if (dotButton == null) {
    return "";
  }

  const destination = dotButton.getAttribute("data-sidebar-destination") ?? "";

  return destination.slice("builtin:orbit:".length);
}

// Playwright serializes this function into the page, where tsx's __name helper is unavailable.
// Keep every helper inline so no nested named function is rewritten during bundling.
// A "Just a moment" page or a challenge frame means the site wants a person to
// pass a check. The bridge never tries to pass it.
export function isHumanCheckShown(): boolean {
  const pageTitle = document.title.toLowerCase();
  const hasCheckTitle = pageTitle.includes("just a moment");
  const checkFrame = document.querySelector(
    'iframe[src*="challenges.cloudflare.com"]',
  );
  const hasCheckFrame = checkFrame != null;

  return hasCheckTitle || hasCheckFrame;
}
