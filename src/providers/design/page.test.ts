// Checks what the open Design page is reported to be and show.

import { describe, expect, test } from "vitest";
import { design } from "@/providers/design/design.ts";
import {
  CHAT_COMPOSER,
  createDesignScript,
  createScriptedDesignTab,
  PROJECT_URL,
  STOP_CONTROL,
} from "@/providers/design/fake-design-tab.ts";

describe("getStatus", function describeGetStatus() {
  test("reads the open project", async function readsTheOpenProject() {
    const script = createDesignScript({
      url: PROJECT_URL,
      present: [CHAT_COMPOSER, STOP_CONTROL],
      projectTitle: "Deck",
      modelLabel: "Opus 4.5",
    });
    const status = await design.getStatus(createScriptedDesignTab(script));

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
    const script = createDesignScript({ url: "https://claude.ai/design" });

    await expect(
      design.getStatus(createScriptedDesignTab(script)),
    ).rejects.toThrow("no composer");
  });
});
