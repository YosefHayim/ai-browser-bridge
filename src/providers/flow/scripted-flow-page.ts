// A fake Flow tab for the tests: it scripts page reads by function name and records clicks.

import type { ChromeTab } from "@/browser/playwright-tab.ts";

const clipUrls = [
  "blob:https://labs.google/skip-me",
  "/fx/api/trpc/media.getMediaUrlRedirect?name=clip-one",
  "/fx/api/trpc/media.getMediaUrlRedirect?name=clip-one",
];

export const freshClipUrl =
  "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=clip-new";

const projectLinks = [
  { href: "/fx/tools/flow/project/proj-one", title: "Cat\n  film" },
  {
    href: "/fx/tools/flow/project/proj-one/edit/scene",
    title: "Cat film",
  },
];

const projectLinksAfterDelete = [
  { href: "/fx/tools/flow/project/proj-two", title: "Dog film" },
];

const ingredientUrls = [
  "/fx/api/trpc/media.getMediaUrlRedirect?name=ing-a",
  "/fx/api/trpc/media.getMediaUrlRedirect?name=ing-a",
];

export class ScriptedFlowPage implements ChromeTab {
  readonly visits: string[] = [];
  readonly clicks: string[] = [];
  readonly evaluated: string[] = [];
  readonly filled: string[] = [];
  missingClick = false;
  missingRead = "";
  downloadStatus = 200;
  fileBase64 = "aGk=";
  removedIngredient = false;
  pickerOpen = false;
  isFramesComposerShown = true;
  isAddMenuOpen = false;
  canChooseFiles = true;
  isPromptShown = false;
  newProjectMissingTries = 0;
  isVideoChosen = false;
  isSingleChosen = false;
  isSettingsOpen = false;
  readonly chosenFiles: string[] = [];
  asksToConfirmDelete = true;
  readsBeforeConfirmWindow = 0;
  refusesDelete = false;
  // With a second project, the list comes back empty after the delete.
  hasSecondProject = false;
  private isDeleteAsked = false;
  private isDeleted = false;
  private currentUrl: string;

  constructor(
    currentUrl = "https://labs.google/fx/tools/flow/project/proj-one",
  ) {
    this.currentUrl = currentUrl;
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<void> {
    this.visits.push(url);
    this.currentUrl = url;
  }

  async count(): Promise<number> {
    return 0;
  }

  async fill(selectors: readonly string[], prompt: string): Promise<boolean> {
    void selectors;

    this.filled.push(prompt);

    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async clickFirst(selectors: readonly string[]): Promise<boolean> {
    const selector = selectors.join(",");

    this.clicks.push(selector);

    if (this.missingClick) {
      return false;
    }

    if (selector.includes("data-bridge-confirm")) {
      this.finishDelete();
    }

    if (selector.includes("ingredient-remove")) {
      this.removedIngredient = true;
    }

    if (selector.includes("Add ingredients")) {
      this.isAddMenuOpen = true;
    }

    if (selector.includes("Add to prompt")) {
      this.isAddMenuOpen = false;
    }

    if (selector.includes("Settings trigger")) {
      this.isSettingsOpen = true;
    }

    if (selector.includes("Video") && this.isSettingsOpen) {
      this.isVideoChosen = true;
    }

    if (selector.includes("x1") && this.isVideoChosen) {
      this.isSingleChosen = true;
    }

    return true;
  }

  async pressEnter(): Promise<void> {
    this.clicks.push("Enter");
  }

  async pressEscape(): Promise<void> {
    this.clicks.push("Escape");
    this.isSettingsOpen = false;
  }

  async clickLabel(label: string): Promise<boolean> {
    this.clicks.push(label);

    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async clickText(label: string): Promise<boolean> {
    this.clicks.push(label);

    if (this.missingClick) {
      return false;
    }

    switch (label) {
      case "New project":
        if (this.newProjectMissingTries > 0) {
          this.newProjectMissingTries -= 1;

          return false;
        }

        this.isPromptShown = true;
        break;
      case "Start":
        this.pickerOpen = true;
        break;
      case "Add to Prompt":
        this.pickerOpen = false;
        break;
      case "Move to trash":
      case "Delete":
        this.isDeleteAsked = true;

        if (this.asksToConfirmDelete == false) {
          this.finishDelete();
        }

        break;
    }

    return true;
  }

  async hover(selector: string): Promise<boolean> {
    this.clicks.push(selector);

    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async setInputFiles(): Promise<boolean> {
    if (this.missingClick) {
      return false;
    }

    return true;
  }

  async chooseFiles(
    clickSelectors: readonly string[],
    paths: readonly string[],
  ): Promise<boolean> {
    this.clicks.push(clickSelectors.join(","));
    this.chosenFiles.push(...paths);

    return this.canChooseFiles;
  }

  async evaluate<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected> {
    const functionName = browserFunction.name;

    this.evaluated.push(functionName);

    if (typeof argument == "string" && argument.startsWith("https://")) {
      this.visits.push(argument);
    }

    if (this.missingRead == functionName) {
      return null as Expected;
    }

    switch (functionName) {
      case "listClipMediaUrls":
        return clipUrls as Expected;
      case "listProjectLinks":
        return this.listShownProjectLinks() as Expected;
      case "listIngredientMediaUrls":
        if (this.removedIngredient) {
          return [] as Expected;
        }

        return ingredientUrls as Expected;
      case "tagFlowControl":
        return true as Expected;
      case "tagIngredientRemove":
        return true as Expected;
      case "listMediaUrls":
        if (this.isDeleted) {
          return [] as Expected;
        }

        return clipUrls as Expected;
      case "markEarlierDialogs":
        return true as Expected;
      case "tagFlowConfirm":
        return this.isConfirmWindowShown() as Expected;
      case "pressEscape":
        return true as Expected;
      case "isFramesComposerShown":
        return this.isFramesComposerShown as Expected;
      case "isFlowPromptShown":
        return this.isPromptShown as Expected;
      case "isFlowAddMenuOpen":
        return this.isAddMenuOpen as Expected;
      case "isFlowUploadReady":
        return true as Expected;
      case "isFlowSingleVideoChosen":
        return (this.isVideoChosen && this.isSingleChosen) as Expected;
      case "isFlowPickerOpen":
        return this.pickerOpen as Expected;
      case "isStartFrameShown":
        return true as Expected;
      case "getTopClipUrl":
        return freshClipUrl as Expected;
      case "getGenerationStatus":
        return {
          generating: false,
          failed: false,
          percent: "",
        } as Expected;
      case "listFlowModelLabels":
        return ["Veo 3.1", "Settings"] as Expected;
      case "getClipFile":
        return {
          status: this.downloadStatus,
          fileBase64: this.fileBase64,
        } as Expected;
      default:
        throw new Error(`No script for ${functionName}`);
    }
  }

  async close(): Promise<void> {}

  private finishDelete(): void {
    if (this.refusesDelete == false) {
      this.isDeleted = true;
    }
  }

  private isConfirmWindowShown(): boolean {
    if (this.isDeleteAsked == false || this.asksToConfirmDelete == false) {
      return false;
    }

    if (this.readsBeforeConfirmWindow > 0) {
      this.readsBeforeConfirmWindow -= 1;

      return false;
    }

    return true;
  }

  private listShownProjectLinks(): { href: string; title: string }[] {
    if (this.hasSecondProject && this.isDeleted) {
      return [];
    }

    if (this.hasSecondProject) {
      return [...projectLinks, ...projectLinksAfterDelete];
    }

    if (this.isDeleted) {
      return projectLinksAfterDelete;
    }

    return projectLinks;
  }
}
