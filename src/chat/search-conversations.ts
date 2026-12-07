// Finds ChatGPT conversations by title from the open sidebar.
// An empty query lists them, and a query ranks the closest titles.

import type { AttachedChrome } from "@/browser/attach-chrome.ts";
import type {
  ChatSite,
  SidebarConversation,
} from "@/providers/sites/chat-site.ts";

export interface ConversationSearchRequest {
  query?: string;
}

export interface ConversationSearchServices {
  browser: AttachedChrome;
  provider: ChatSite;
}

export async function searchConversations(
  searchServices: ConversationSearchServices,
  searchRequest: ConversationSearchRequest,
): Promise<SidebarConversation[]> {
  const page = await searchServices.browser.findOrOpenPage(
    searchServices.provider.homeUrl,
  );

  await searchServices.provider.openConversation(page);

  return await searchServices.provider.listConversations(
    page,
    searchRequest.query,
  );
}
