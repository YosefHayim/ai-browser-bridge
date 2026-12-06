import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";
import { design } from "./design.ts";

const CHAT_COMPOSER = '[data-testid="chat-composer-input"]';
const CHAT_SEND = '[data-testid="chat-send-button"]';
const HOME_COMPOSER = '[data-testid="home-composer-input"]';
const HOME_SEND = '[data-testid="home-composer-send"]';
const STOP_CONTROL = '[data-testid="pill-stop-button"]';
const MODEL_CONTROL = '[data-testid="model-selector-button"]';
const PROJECT_URL = "https://claude.ai/design/p/p1";

interface DesignFailure {
  status: number;
  serviceMessage: string;
}

interface DesignServiceRecord {
  methodName: string;
  callMessage: string;
  organizationUuid: string;
}

interface DesignScript {
  url: string;
  present: readonly string[];
  organizationUuid: string | null;
  replies: Record<string, unknown>;
  failures: Record<string, DesignFailure>;
  projectTitle: string;
  modelLabel: string;
  menuLabels: readonly string[];
  zipStatus: number;
  zipBase64: string;
  fillOk: boolean;
  clickOk: boolean;
  urlAfterClick?: string;
  filled: string[];
  clicked: string[];
  clickedLabels: string[];
  serviceCalls: DesignServiceRecord[];
  urls: string[];
}

function designScript(overrides: Partial<DesignScript> = {}): DesignScript {
  const script: DesignScript = {
    url: "https://claude.ai/design",
    present: [],
    organizationUuid: "org-1",
    replies: {},
    failures: {},
    projectTitle: "",
    modelLabel: "",
    menuLabels: [],
    zipStatus: 200,
    zipBase64: "",
    fillOk: true,
    clickOk: true,
    filled: [],
    clicked: [],
    clickedLabels: [],
    serviceCalls: [],
    urls: [],
  };

  if (overrides.url != null) script.url = overrides.url;
  if (overrides.present != null) script.present = overrides.present;
  if (Object.hasOwn(overrides, "organizationUuid")) {
    script.organizationUuid = overrides.organizationUuid ?? null;
  }
  if (overrides.replies != null) script.replies = overrides.replies;
  if (overrides.failures != null) script.failures = overrides.failures;
  if (overrides.projectTitle != null)
    script.projectTitle = overrides.projectTitle;
  if (overrides.modelLabel != null) script.modelLabel = overrides.modelLabel;
  if (overrides.menuLabels != null) script.menuLabels = overrides.menuLabels;
  if (overrides.zipStatus != null) script.zipStatus = overrides.zipStatus;
  if (overrides.zipBase64 != null) script.zipBase64 = overrides.zipBase64;
  if (overrides.fillOk != null) script.fillOk = overrides.fillOk;
  if (overrides.clickOk != null) script.clickOk = overrides.clickOk;
  if (overrides.urlAfterClick != null)
    script.urlAfterClick = overrides.urlAfterClick;

  return script;
}

function scriptedDesignTab(script: DesignScript): ChromeTab {
  let currentUrl = script.url;

  return {
    url() {
      return currentUrl;
    },
    async goto(url: string) {
      currentUrl = url;
      script.urls.push(url);
    },
    async count(selector: string) {
      if (script.present.includes(selector)) return 1;

      return 0;
    },
    async fill(_selectors: readonly string[], prompt: string) {
      script.filled.push(prompt);

      return script.fillOk;
    },
    async clickFirst(selectors: readonly string[]) {
      const firstSelector = selectors[0];

      if (firstSelector != null) script.clicked.push(firstSelector);
      if (script.urlAfterClick != null) currentUrl = script.urlAfterClick;

      return script.clickOk;
    },
    async pressEnter() {},
    async clickLabel() {
      return false;
    },
    async clickText(label: string) {
      script.clickedLabels.push(label);

      return true;
    },
    async hover() {
      return false;
    },
    async setInputFiles() {
      return false;
    },
    async evaluate<Argument, Expected>(
      browserFunction: (argument: Argument) => Expected | Promise<Expected>,
      argument?: Argument,
    ): Promise<Expected> {
      return (await runPageFunction(
        script,
        browserFunction.name,
        argument,
      )) as Expected;
    },
    async close() {},
  };
}

async function runPageFunction(
  script: DesignScript,
  functionName: string,
  argument: unknown,
): Promise<unknown> {
  if (functionName == "readDesignOrganization") {
    if (script.organizationUuid == null) return "";

    return script.organizationUuid;
  }

  if (functionName == "readDesignProjectTitle") return script.projectTitle;
  if (functionName == "readDesignModelLabel") return script.modelLabel;
  if (functionName == "readDesignMenuLabels") return script.menuLabels;
  if (functionName == "clickDesignModelControl") return false;

  if (functionName == "postDesignService")
    return recordService(script, argument);

  if (functionName == "downloadDesignZip") {
    return { status: script.zipStatus, fileBase64: script.zipBase64 };
  }

  throw new Error(`Unexpected page function ${functionName}`);
}

function recordService(script: DesignScript, argument: unknown): DesignFailure {
  if (typeof argument != "object" || argument == null) {
    throw new Error("Design service call was not an object.");
  }

  const methodName = Reflect.get(argument, "methodName");
  const callMessage = Reflect.get(argument, "callMessage");
  const organizationUuid = Reflect.get(argument, "organizationUuid");

  if (
    typeof methodName != "string" ||
    typeof callMessage != "string" ||
    typeof organizationUuid != "string"
  ) {
    throw new Error("Design service call was missing its fields.");
  }

  script.serviceCalls.push({ methodName, callMessage, organizationUuid });

  const failure = script.failures[methodName];

  if (failure != null) return failure;

  if (Object.hasOwn(script.replies, methodName)) {
    return {
      status: 200,
      serviceMessage: JSON.stringify(script.replies[methodName]),
    };
  }

  return {
    status: 404,
    serviceMessage: JSON.stringify({ message: "missing" }),
  };
}

function serviceCall(
  script: DesignScript,
  methodName: string,
): DesignServiceRecord {
  for (const call of script.serviceCalls) {
    if (call.methodName == methodName) return call;
  }

  throw new Error(`Missing ${methodName} call`);
}

function callField(
  script: DesignScript,
  methodName: string,
  key: string,
): unknown {
  const parsed: unknown = JSON.parse(
    serviceCall(script, methodName).callMessage,
  );

  if (typeof parsed != "object" || parsed == null) {
    throw new Error(`${methodName} call was not an object`);
  }

  return Reflect.get(parsed, key);
}

function encodeProjectDocument(projectDocument: unknown): string {
  return Buffer.from(JSON.stringify(projectDocument), "utf8").toString(
    "base64",
  );
}

function deckDocument(): unknown {
  return {
    customFlag: true,
    chats: {
      c1: {
        id: "c1",
        title: "Deck chat",
        messages: [
          {
            id: "m1",
            role: "user",
            content: "Hello",
            timestamp: "2026-01-01T00:00:00Z",
          },
          { id: "m2", role: "assistant", kind: "text", content: "Done" },
        ],
      },
    },
    closedChats: [],
    viewState: { activeChatId: "c1" },
  };
}

function projectListReply(): unknown {
  return {
    items: [
      {
        projectId: "p1",
        name: "Deck",
        viewedAt: "2026-01-01T00:00:00Z",
        isFavorite: true,
        isOwned: true,
        sharing: {
          scope: "SCOPE_ORG",
          linkPermission: "LINK_PERMISSION_EDIT",
        },
      },
      {
        projectId: "ds1",
        name: "Brand",
        type: "PROJECT_TYPE_DESIGN_SYSTEM",
      },
    ],
    cursor: "",
  };
}

async function expectMissingOrganization(
  run: () => Promise<unknown>,
): Promise<void> {
  await expect(run()).rejects.toThrow(/no active organization/);
}

describe("getStatus", function describeGetStatus() {
  test("reads the open project", async function readsTheOpenProject() {
    const script = designScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER, STOP_CONTROL],
      projectTitle: "Deck",
      modelLabel: "Opus 4.5",
    });
    const status = await design.getStatus(scriptedDesignTab(script));

    expect(status.place).toEqual({
      pageKind: "project",
      url: PROJECT_URL,
      projectId: "p1",
      projectTitle: "Deck",
    });
    expect(status.model).toBe("Opus 4.5");
    expect(status.busy).toBe(true);
    expect(status.availableCommands).toContain("delete");
    expect(status.manual).toContain("Comments");
  });

  test("throws when the composer is missing", async function throwsWhenComposerMissing() {
    const script = designScript({ url: "https://claude.ai/design" });

    await expect(design.getStatus(scriptedDesignTab(script))).rejects.toThrow(
      /no composer/,
    );
  });
});

describe("listProjects", function describeListProjects() {
  test("lists projects and skips design systems", async function listsProjects() {
    const script = designScript({
      replies: { ListProjects: projectListReply() },
    });
    const projects = await design.listProjects(
      scriptedDesignTab(script),
      "deck",
    );

    expect(projects).toEqual([
      {
        id: "p1",
        name: "Deck",
        kind: "projects",
        url: PROJECT_URL,
        marks: {
          viewedAt: "2026-01-01T00:00:00Z",
          favorite: true,
          owned: true,
          sharing: { access: "workspace", permission: "edit" },
        },
      },
    ]);
    expect(serviceCall(script, "ListProjects").organizationUuid).toBe("org-1");
    expect(callField(script, "ListProjects", "q")).toBe("deck");
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.listProjects(scriptedDesignTab(script)),
    );
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("getCatalog", function describeGetCatalog() {
  test("returns templates, models, and design systems", async function returnsCatalog() {
    const script = designScript({
      replies: {
        GetMe: {
          modelPresets: [
            {
              id: "claude-opus",
              label: "Opus",
              description: "Strong",
              effortOptions: [{ id: "high", name: "High" }],
            },
          ],
          defaultModelId: "claude-opus",
        },
        ListProjects: {
          items: [
            {
              projectId: "ds1",
              name: "Brand",
              type: "PROJECT_TYPE_DESIGN_SYSTEM",
            },
          ],
          cursor: "",
        },
        GetOrgSettings: { defaultDesignSystemProjectUuid: "ds1" },
      },
    });
    const catalog = await design.getCatalog(scriptedDesignTab(script));

    expect(catalog.templates).toContain("Slides");
    expect(catalog.models).toEqual([
      {
        id: "claude-opus",
        label: "Opus",
        description: "Strong",
        efforts: ["High"],
        isDefault: true,
      },
    ]);
    expect(catalog.designSystems).toEqual([
      { id: "ds1", name: "Brand", isOrgDefault: true },
    ]);
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.getCatalog(scriptedDesignTab(script)),
    );
  });
});

describe("chooseModel", function describeChooseModel() {
  test("picks a model and an effort", async function picksModelAndEffort() {
    const script = designScript({
      present: [HOME_COMPOSER, MODEL_CONTROL],
      menuLabels: ["Opus 4.5", "Sonnet 4.5", "High"],
      modelLabel: "Opus 4.5 · High",
    });
    const shown = await design.chooseModel(
      scriptedDesignTab(script),
      "Opus",
      "High",
    );

    expect(shown).toBe("Opus 4.5 · High");
    expect(script.clicked).toEqual([MODEL_CONTROL]);
    expect(script.clickedLabels).toEqual(["Opus 4.5", "Effort", "High"]);
  });

  test("throws when the model control is missing", async function throwsWhenModelMissing() {
    const script = designScript();

    await expect(
      design.chooseModel(scriptedDesignTab(script), "Opus"),
    ).rejects.toThrow(/model control/);
  });
});

describe("openProject", function describeOpenProject() {
  test("opens the project composer", async function opensProjectComposer() {
    const script = designScript({ present: [CHAT_COMPOSER] });
    const opened = await design.openProject(scriptedDesignTab(script), "p1");

    expect(opened).toEqual({ projectId: "p1", url: PROJECT_URL });
    expect(script.urls).toEqual([PROJECT_URL]);
  });

  test("throws when the composer is missing", async function throwsWhenComposerMissing() {
    const script = designScript();

    await expect(
      design.openProject(scriptedDesignTab(script), "p1"),
    ).rejects.toThrow(/composer/);
  });
});

describe("createProject", function describeCreateProject() {
  test("creates a blank project", async function createsBlankProject() {
    const script = designScript({
      replies: {
        CreateProject: { projectId: "p1" },
        GetProject: { projectId: "p1", name: "Deck" },
      },
    });
    const project = await design.createProject(
      scriptedDesignTab(script),
      "Deck",
    );

    expect(project.id).toBe("p1");
    expect(project.name).toBe("Deck");
    expect(project.url).toBe(PROJECT_URL);
    expect(callField(script, "CreateProject", "name")).toBe("Deck");
  });

  test("creates a project from the home composer", async function createsFromPrompt() {
    const script = designScript({
      present: [HOME_COMPOSER],
      urlAfterClick: "https://claude.ai/design/p/p9",
      replies: {
        UpdateProject: {},
        GetProject: { projectId: "p9", name: "Deck" },
      },
    });
    const project = await design.createProject(
      scriptedDesignTab(script),
      "Deck",
      "Make a deck",
    );

    expect(project).toMatchObject({ id: "p9", name: "Deck" });
    expect(script.filled).toEqual(["Make a deck"]);
    expect(script.clicked).toEqual([HOME_SEND]);
    expect(callField(script, "UpdateProject", "name")).toBe("Deck");
  });

  test("throws when the home composer is missing", async function throwsWhenHomeComposerMissing() {
    const script = designScript();

    await expect(
      design.createProject(scriptedDesignTab(script), "Deck", "Make a deck"),
    ).rejects.toThrow(/home composer/);
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("sendMessage", function describeSendMessage() {
  test("fills the composer and clicks send", async function fillsComposerAndSends() {
    const script = designScript({ present: [CHAT_COMPOSER] });
    const sent = await design.sendMessage(
      scriptedDesignTab(script),
      "p1",
      "Hello",
    );

    expect(sent).toEqual({ projectId: "p1", message: "Hello" });
    expect(script.filled).toEqual(["Hello"]);
    expect(script.clicked).toEqual([CHAT_SEND]);
  });

  test("throws when the composer is missing", async function throwsWhenComposerMissing() {
    const script = designScript();

    await expect(
      design.sendMessage(scriptedDesignTab(script), "p1", "Hello"),
    ).rejects.toThrow(/composer/);
  });
});

describe("getConversation", function describeGetConversation() {
  test("reads the active conversation", async function readsActiveConversation() {
    const script = designScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(deckDocument()),
          version: "v3",
        },
      },
    });
    const read = await design.getConversation(scriptedDesignTab(script), "p1");

    expect(read.projectId).toBe("p1");
    expect(read.conversations).toHaveLength(1);
    expect(read.conversation).toMatchObject({
      id: "c1",
      title: "Deck chat",
      messageCount: 2,
      marks: { active: true, open: true, lastOpened: null },
    });
    expect(read.messages).toEqual([
      {
        id: "m1",
        role: "user",
        kind: null,
        messageCopy: "Hello",
        sentAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "m2",
        role: "assistant",
        kind: "text",
        messageCopy: "Done",
        sentAt: null,
      },
    ]);
  });

  test("throws when the project has no conversation", async function throwsWhenConversationMissing() {
    const script = designScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument({ chats: {}, closedChats: [] }),
          version: "v1",
        },
      },
    });

    await expect(
      design.getConversation(scriptedDesignTab(script), "p1"),
    ).rejects.toThrow(/no such conversation/);
  });
});

describe("renameConversation", function describeRenameConversation() {
  test("renames an open conversation", async function renamesOpenConversation() {
    const script = designScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(deckDocument()),
          version: "v3",
        },
        UpdateProjectData: {},
      },
    });

    await design.renameConversation(
      scriptedDesignTab(script),
      "p1",
      "c1",
      "Renamed",
    );

    const encoded = callField(script, "UpdateProjectData", "data");
    const decoded: unknown = JSON.parse(
      Buffer.from(String(encoded), "base64").toString("utf8"),
    );

    expect(callField(script, "UpdateProjectData", "expectedVersion")).toBe(
      "v3",
    );
    expect(decoded).toMatchObject({
      customFlag: true,
      chats: {
        c1: { title: "Renamed", titleIsGenerated: false },
      },
    });
  });

  test("throws when the conversation is missing", async function throwsWhenConversationMissing() {
    const script = designScript({
      replies: {
        GetProjectData: {
          data: encodeProjectDocument(deckDocument()),
          version: "v3",
        },
      },
    });

    await expect(
      design.renameConversation(
        scriptedDesignTab(script),
        "p1",
        "missing",
        "Renamed",
      ),
    ).rejects.toThrow(/no conversation missing/);
  });
});

describe("renameProject", function describeRenameProject() {
  test("renames the project", async function renamesTheProject() {
    const script = designScript({ replies: { UpdateProject: {} } });

    await design.renameProject(scriptedDesignTab(script), "p1", "Next");

    expect(callField(script, "UpdateProject", "name")).toBe("Next");
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.renameProject(scriptedDesignTab(script), "p1", "Next"),
    );
  });
});

describe("duplicateProject", function describeDuplicateProject() {
  test("returns the copy id", async function returnsCopyId() {
    const script = designScript({
      replies: { DuplicateProject: { projectId: "p2" } },
    });
    const copyId = await design.duplicateProject(
      scriptedDesignTab(script),
      "p1",
    );

    expect(copyId).toBe("p2");
    expect(callField(script, "DuplicateProject", "projectId")).toBe("p1");
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.duplicateProject(scriptedDesignTab(script), "p1"),
    );
  });
});

describe("starProject", function describeStarProject() {
  test("stars the project", async function starsTheProject() {
    const script = designScript({ replies: { SetProjectFavorite: {} } });

    await design.starProject(scriptedDesignTab(script), "p1");

    expect(callField(script, "SetProjectFavorite", "favorite")).toBe(true);
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.starProject(scriptedDesignTab(script), "p1"),
    );
  });
});

describe("deleteProject", function describeDeleteProject() {
  test("deletes the project", async function deletesTheProject() {
    const script = designScript({ replies: { DeleteProject: {} } });

    await design.deleteProject(scriptedDesignTab(script), "p1");

    expect(serviceCall(script, "DeleteProject").methodName).toBe(
      "DeleteProject",
    );
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.deleteProject(scriptedDesignTab(script), "p1"),
    );
  });
});

describe("listFiles", function describeListFiles() {
  test("lists one file", async function listsOneFile() {
    const script = designScript({
      replies: {
        ListFiles: {
          entries: [
            {
              path: "index.html",
              type: "file",
              size: "4",
              contentType: "text/html",
              updatedAt: "2026-01-01T00:00:00Z",
            },
          ],
          total: 1,
        },
      },
    });
    const files = await design.listFiles(scriptedDesignTab(script), "p1");

    expect(files).toEqual([
      {
        path: "index.html",
        kind: "file",
        size: 4,
        mimeType: "text/html",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  test("throws without an organization", async function throwsWithoutOrganization() {
    const script = designScript({ organizationUuid: null });

    await expectMissingOrganization(() =>
      design.listFiles(scriptedDesignTab(script), "p1"),
    );
  });
});

describe("putFiles", function describePutFiles() {
  test("writes a local file into the project", async function writesLocalFile() {
    const directory = await mkdtemp(join(tmpdir(), "design-put-"));

    try {
      const filePath = join(directory, "note.txt");

      await writeFile(filePath, "harbor\n");

      const script = designScript({
        url: PROJECT_URL,
        replies: {
          WriteFiles: { files: [{ path: "note.txt", version: "3" }] },
        },
      });
      const stored = await design.putFiles(scriptedDesignTab(script), "p1", [
        filePath,
      ]);
      const uploads = callField(script, "WriteFiles", "files");

      expect(stored).toEqual([{ path: "note.txt", version: "3" }]);
      expect(callField(script, "WriteFiles", "deduplicate")).toBe(false);
      expect(uploads).toEqual([
        {
          path: "note.txt",
          data: Buffer.from("harbor\n").toString("base64"),
          mimeType: "text/plain",
          encoding: "base64",
        },
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws while a turn is running", async function throwsWhileTurnRunning() {
    const script = designScript({
      url: PROJECT_URL,
      present: [STOP_CONTROL],
    });

    await expect(
      design.putFiles(scriptedDesignTab(script), "p1", ["note.txt"]),
    ).rejects.toThrow(/running a turn/);
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("deleteFiles", function describeDeleteFiles() {
  test("deletes a project file", async function deletesProjectFile() {
    const script = designScript({
      url: PROJECT_URL,
      replies: { DeleteFile: { deleted: 1 } },
    });
    const removed = await design.deleteFiles(scriptedDesignTab(script), "p1", [
      "note.txt",
    ]);

    expect(removed).toEqual([{ path: "note.txt", deleted: 1 }]);
  });

  test("throws while a turn is running", async function throwsWhileTurnRunning() {
    const script = designScript({
      url: PROJECT_URL,
      present: [STOP_CONTROL],
    });

    await expect(
      design.deleteFiles(scriptedDesignTab(script), "p1", ["note.txt"]),
    ).rejects.toThrow(/running a turn/);
    expect(script.serviceCalls).toEqual([]);
  });
});

describe("downloadFiles", function describeDownloadFiles() {
  test("writes the listed file", async function writesListedFile() {
    const directory = await mkdtemp(join(tmpdir(), "design-download-"));

    try {
      const script = designScript({
        replies: {
          ListFiles: {
            entries: [{ path: "index.html", type: "file" }],
            total: 1,
          },
          GetFile: { content: Buffer.from("hi").toString("base64") },
        },
      });
      const written = await design.downloadFiles(
        scriptedDesignTab(script),
        "p1",
        directory,
      );
      const saved = await readFile(written[0] ?? "", "utf8");

      expect(written).toEqual([join(directory, "index.html")]);
      expect(saved).toBe("hi");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when the file reply fails", async function throwsWhenFileReplyFails() {
    const directory = await mkdtemp(join(tmpdir(), "design-download-"));

    try {
      const script = designScript({
        failures: {
          GetFile: {
            status: 404,
            serviceMessage: JSON.stringify({ message: "missing file" }),
          },
        },
      });

      await expect(
        design.downloadFiles(scriptedDesignTab(script), "p1", directory, [
          "missing.txt",
        ]),
      ).rejects.toThrow(/missing file/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when a path escapes the folder", async function throwsWhenPathEscapes() {
    const directory = await mkdtemp(join(tmpdir(), "design-download-"));

    try {
      const script = designScript();

      await expect(
        design.downloadFiles(scriptedDesignTab(script), "p1", directory, [
          "../secret.txt",
        ]),
      ).rejects.toThrow(/escapes the download folder/);
      expect(script.serviceCalls).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("downloadZip", function describeDownloadZip() {
  test("writes the project archive", async function writesProjectArchive() {
    const directory = await mkdtemp(join(tmpdir(), "design-zip-"));

    try {
      const script = designScript({
        zipBase64: Buffer.from("zip-bytes").toString("base64"),
      });
      const archivePath = await design.downloadZip(
        scriptedDesignTab(script),
        "p1",
        directory,
      );
      const saved = await readFile(archivePath, "utf8");

      expect(archivePath).toBe(join(directory, "p1.zip"));
      expect(saved).toBe("zip-bytes");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("throws when the archive reply fails", async function throwsWhenArchiveFails() {
    const directory = await mkdtemp(join(tmpdir(), "design-zip-"));

    try {
      const script = designScript({ zipStatus: 500 });

      await expect(
        design.downloadZip(scriptedDesignTab(script), "p1", directory),
      ).rejects.toThrow(/zip download failed \(500\)/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("shareProject", function describeShareProject() {
  test("shares the project with the workspace", async function sharesWithWorkspace() {
    const script = designScript({
      replies: {
        UpdateSharing: {
          sharing: {
            scope: "SCOPE_ORG",
            linkPermission: "LINK_PERMISSION_EDIT",
          },
        },
      },
    });
    const link = await design.shareProject(
      scriptedDesignTab(script),
      "p1",
      "workspace",
      "edit",
    );

    expect(link).toEqual({
      url: PROJECT_URL,
      access: "workspace",
      permission: "edit",
    });
    expect(callField(script, "UpdateSharing", "scope")).toBe("SCOPE_ORG");
    expect(callField(script, "UpdateSharing", "linkPermission")).toBe(
      "LINK_PERMISSION_EDIT",
    );
  });

  test("throws for an unknown access", async function throwsForUnknownAccess() {
    const script = designScript();

    await expect(
      design.shareProject(scriptedDesignTab(script), "p1", "public", "view"),
    ).rejects.toThrow(/unknown share access/);
    expect(script.serviceCalls).toEqual([]);
  });

  test("throws for an unknown permission", async function throwsForUnknownPermission() {
    const script = designScript();

    await expect(
      design.shareProject(scriptedDesignTab(script), "p1", "private", "owner"),
    ).rejects.toThrow(/unknown share permission/);
    expect(script.serviceCalls).toEqual([]);
  });
});
