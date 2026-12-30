// A fake ChatGPT projects page for the tests: it keeps a list of projects and
// changes it the way the real page does, or refuses to.

import type { ChromeTab } from "@/browser/playwright-tab.ts";
import type { ChatProject } from "./action.ts";

export class ScriptedProjectsPage implements ChromeTab {
  projects: ChatProject[];
  refusesChanges = false;
  losesListAfterChange = false;
  listStatusAfterChange = 200;
  private hasSentChange = false;
  readsBeforeConfirmWindow = 0;
  private openedProjectId = "";
  private typedName = "";

  constructor(projects: ChatProject[]) {
    this.projects = projects;
  }

  url(): string {
    return "https://chatgpt.com/projects";
  }

  async goto(): Promise<void> {}

  async count(): Promise<number> {
    return 0;
  }

  async fill(
    _selectors: readonly string[],
    typedWords: string,
  ): Promise<boolean> {
    this.typedName = typedWords;

    return true;
  }

  async clickFirst(): Promise<boolean> {
    return true;
  }

  async pressEnter(): Promise<void> {}

  async pressEscape(): Promise<void> {}

  async clickLabel(): Promise<boolean> {
    return false;
  }

  // Like the real tab, this takes the first control that contains the words.
  async clickText(label: string): Promise<boolean> {
    if (label == "Project settings" || label == "Delete project") {
      return true;
    }

    if (label == "Save") {
      this.renameOpenedProject();

      return true;
    }

    const matchingProject = this.projects.find(function containsLabel(project) {
      return project.name.includes(label);
    });

    if (matchingProject == null) {
      return false;
    }

    this.openedProjectId = matchingProject.id;

    return true;
  }

  async hover(): Promise<boolean> {
    return true;
  }

  async setInputFiles(): Promise<boolean> {
    return false;
  }

  async evaluate<Argument, Expected>(
    browserFunction: (argument: Argument) => Expected | Promise<Expected>,
    argument?: Argument,
  ): Promise<Expected> {
    switch (browserFunction.name) {
      case "getProjectControls":
        return "Create" as Expected;
      case "commitProjectName":
        return true as Expected;
      case "clickNamedControl":
        return this.openProjectActions(String(argument)) as Expected;
      case "clickEnabledProjectButton":
        this.addTypedProject();

        return true as Expected;
      case "clickDialogDelete":
        return this.confirmDelete() as Expected;
      case "sendChatGptAttempt":
        return {
          kind: "answered",
          http: {
            status: this.getListStatus(),
            bodyText: this.describeProjectList(),
          },
        } as Expected;
      default:
        throw new Error(`No script for ${browserFunction.name}`);
    }
  }

  async close(): Promise<void> {}

  private openProjectActions(label: string): boolean {
    const namedProject = this.projects.find(function hasActionsLabel(project) {
      return label == `Project actions for ${project.name}`;
    });

    if (namedProject == null) {
      return false;
    }

    this.openedProjectId = namedProject.id;

    return true;
  }

  private addTypedProject(): void {
    if (this.refusesChanges) {
      return;
    }

    const createdProject = { id: "g-p-created", name: this.typedName };

    this.projects = [...this.projects, createdProject];
  }

  private renameOpenedProject(): void {
    if (this.refusesChanges) {
      return;
    }

    for (const project of this.projects) {
      if (project.id == this.openedProjectId) {
        project.name = this.typedName;
      }
    }
  }

  private confirmDelete(): boolean {
    if (this.readsBeforeConfirmWindow > 0) {
      this.readsBeforeConfirmWindow -= 1;

      return false;
    }

    this.hasSentChange = true;

    if (this.refusesChanges) {
      return true;
    }

    const openedProjectId = this.openedProjectId;

    this.projects = this.projects.filter(function isKept(project) {
      return project.id != openedProjectId;
    });

    return true;
  }

  private getListStatus(): number {
    if (this.hasSentChange) {
      return this.listStatusAfterChange;
    }

    return 200;
  }

  private describeProjectList(): string {
    if (this.hasSentChange && this.losesListAfterChange) {
      return JSON.stringify({ items: [] });
    }

    const listedProjects = this.projects.map(function toListed(project) {
      return { gizmo: { id: project.id, display: { name: project.name } } };
    });

    return JSON.stringify({ items: listedProjects });
  }
}
