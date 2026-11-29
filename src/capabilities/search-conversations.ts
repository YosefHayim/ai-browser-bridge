import type { ChromeProfileController } from "@/browser/browser-controller.ts";
import type { ChatWebProvider, SidebarConversationRef } from "@/providers/types.ts";

export interface ConversationSearchRequest {
  query?: string;
}

export interface ConversationSearchServices {
  browser: ChromeProfileController;
  provider: ChatWebProvider;
}

export async function searchConversations(
  searchServices: ConversationSearchServices,
  searchRequest: ConversationSearchRequest,
): Promise<SidebarConversationRef[]> {
  const page = await searchServices.browser.findOrOpenPage(searchServices.provider.homeUrl);
  await searchServices.provider.openConversation(page);
  return await searchServices.provider.listConversations(page, searchRequest.query);
}
