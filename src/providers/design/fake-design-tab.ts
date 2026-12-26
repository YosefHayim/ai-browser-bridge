// A scripted stand-in for the signed-in Design tab, shared by the Design tests.

import { expect } from "vitest";
import type { ChromeTab } from "@/browser/playwright-tab.ts";

export const CHAT_COMPOSER = '[data-testid="chat-composer-input"]';
export const HOME_COMPOSER = '[data-testid="home-composer-input"]';
export const STOP_CONTROL = '[data-testid="pill-stop-button"]';
export const PROJECT_URL = "https://claude.ai/design/p/p1";

interface DesignFailure {
  status: number;
  serviceMessage: string;
}

interface DesignServiceCall {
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
  serviceCalls: DesignServiceCall[];
  urls: string[];
  nextReplies: Record<string, unknown[]>;
  templateReady: boolean;
  pickFilesOk: boolean;
  fileFieldOk: boolean;
  clickTextOk: boolean;
  pickedPaths: string[];
}

export function createDesignScript(
  overrides: Partial<DesignScript> = {},
): DesignScript {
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
    nextReplies: {},
    templateReady: false,
    pickFilesOk: false,
    fileFieldOk: false,
    clickTextOk: true,
    pickedPaths: [],
  };

  if (overrides.url != null) {
    script.url = overrides.url;
  }

  if (overrides.present != null) {
    script.present = overrides.present;
  }

  if (Object.hasOwn(overrides, "organizationUuid")) {
    script.organizationUuid = overrides.organizationUuid ?? null;
  }

  if (overrides.replies != null) {
    script.replies = overrides.replies;
  }

  if (overrides.failures != null) {
    script.failures = overrides.failures;
  }

  if (overrides.projectTitle != null) {
    script.projectTitle = overrides.projectTitle;
  }

  if (overrides.modelLabel != null) {
    script.modelLabel = overrides.modelLabel;
  }

  if (overrides.menuLabels != null) {
    script.menuLabels = overrides.menuLabels;
  }

  if (overrides.zipStatus != null) {
    script.zipStatus = overrides.zipStatus;
  }

  if (overrides.zipBase64 != null) {
    script.zipBase64 = overrides.zipBase64;
  }

  if (overrides.fillOk != null) {
    script.fillOk = overrides.fillOk;
  }

  if (overrides.clickOk != null) {
    script.clickOk = overrides.clickOk;
  }

  if (overrides.urlAfterClick != null) {
    script.urlAfterClick = overrides.urlAfterClick;
  }

  if (overrides.nextReplies != null) {
    script.nextReplies = overrides.nextReplies;
  }

  if (overrides.templateReady != null) {
    script.templateReady = overrides.templateReady;
  }

  if (overrides.pickFilesOk != null) {
    script.pickFilesOk = overrides.pickFilesOk;
  }

  if (overrides.fileFieldOk != null) {
    script.fileFieldOk = overrides.fileFieldOk;
  }

  if (overrides.clickTextOk != null) {
    script.clickTextOk = overrides.clickTextOk;
  }

  return script;
}

export function createScriptedDesignTab(script: DesignScript): ChromeTab {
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
      if (script.present.includes(selector)) {
        return 1;
      }

      return 0;
    },
    async fill(_selectors: readonly string[], prompt: string) {
      script.filled.push(prompt);

      return script.fillOk;
    },
    async clickFirst(selectors: readonly string[]) {
      const firstSelector = selectors[0];

      if (firstSelector != null) {
        script.clicked.push(firstSelector);
      }

      if (script.urlAfterClick != null) {
        currentUrl = script.urlAfterClick;
      }

      return script.clickOk;
    },
    async pressEnter() {},
    async pressEscape() {},
    async clickLabel() {
      return false;
    },
    async clickText(label: string) {
      script.clickedLabels.push(label);

      return script.clickTextOk;
    },
    async hover() {
      return false;
    },
    async setInputFiles(_selector: string, paths: readonly string[]) {
      for (const filePath of paths) {
        script.pickedPaths.push(filePath);
      }

      return script.fileFieldOk;
    },
    async pickFiles(selectors: readonly string[], paths: readonly string[]) {
      const selector = selectors[0];

      if (selector != null) {
        script.clicked.push(selector);
      }

      for (const filePath of paths) {
        script.pickedPaths.push(filePath);
      }

      return script.pickFilesOk;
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
  if (functionName == "getDesignOrganization") {
    if (script.organizationUuid == null) {
      return "";
    }

    return script.organizationUuid;
  }

  if (functionName == "getDesignProjectTitle") {
    return script.projectTitle;
  }

  if (functionName == "getDesignModelLabel") {
    return script.modelLabel;
  }

  if (functionName == "listDesignMenuLabels") {
    return script.menuLabels;
  }

  if (functionName == "clickDesignModelControl") {
    return false;
  }

  if (functionName == "clickDesignTemplate") {
    if (typeof argument == "string") {
      script.clickedLabels.push(argument);
    }

    return script.templateReady;
  }

  if (functionName == "postDesignService") {
    return answerServiceCall(script, argument);
  }

  if (functionName == "downloadDesignZip") {
    return { status: script.zipStatus, fileBase64: script.zipBase64 };
  }

  throw new Error(`Unexpected page function ${functionName}`);
}

function answerServiceCall(
  script: DesignScript,
  argument: unknown,
): DesignFailure {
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

  const queued = script.nextReplies[methodName];

  if (queued != null && queued.length > 0) {
    const nextReply = queued.shift();

    if (nextReply != null) {
      return {
        status: 200,
        serviceMessage: JSON.stringify(nextReply),
      };
    }
  }

  const failure = script.failures[methodName];

  if (failure != null) {
    return failure;
  }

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

export function getServiceCall(
  script: DesignScript,
  methodName: string,
): DesignServiceCall {
  for (const call of script.serviceCalls) {
    if (call.methodName == methodName) {
      return call;
    }
  }

  throw new Error(`Missing ${methodName} call`);
}

export function getCallField(
  script: DesignScript,
  methodName: string,
  key: string,
): unknown {
  const parsed: unknown = JSON.parse(
    getServiceCall(script, methodName).callMessage,
  );

  if (typeof parsed != "object" || parsed == null) {
    throw new Error(`${methodName} call was not an object`);
  }

  return Reflect.get(parsed, key);
}

export function encodeProjectDocument(projectDocument: unknown): string {
  return Buffer.from(JSON.stringify(projectDocument), "utf8").toString(
    "base64",
  );
}

export function createDeckDocument(): unknown {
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

export async function expectMissingOrganization(
  run: () => Promise<unknown>,
): Promise<void> {
  await expect(run()).rejects.toThrow("no active organization");
}
