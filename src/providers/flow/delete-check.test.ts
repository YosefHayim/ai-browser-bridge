// Checks that Flow changes only the open project, and that a delete is reported
// only after the clip or the project is gone.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { flow } from "./flow.ts";
import { ScriptedFlowPage } from "./scripted-flow-page.ts";

vi.mock(import("node:timers/promises"), async (importOriginal) => {
  const timersModule = await importOriginal();

  return {
    ...timersModule,
    setTimeout: vi.fn(async (milliseconds?: number) => {
      vi.setSystemTime(Date.now() + (milliseconds ?? 0));
    }) as typeof timersModule.setTimeout,
  };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("no Flow project is open", () => {
  test("deleteProject clicks nothing and asks to open the project", async () => {
    const page = new ScriptedFlowPage("https://flow.google.com/");

    await expect(flow.deleteProject(page)).rejects.toThrow(
      "Open the project in Flow first.",
    );
    expect(page.clicks).toEqual([]);
  });

  test("renameProject clicks nothing and asks to open the project", async () => {
    const page = new ScriptedFlowPage("https://flow.google.com/");

    await expect(flow.renameProject(page, "Harbor")).rejects.toThrow(
      "Open the project in Flow first.",
    );
    expect(page.clicks).toEqual([]);
  });
});

describe("deleteClip", () => {
  test("confirms in a window that comes late", async () => {
    const page = new ScriptedFlowPage();

    page.readsBeforeConfirmWindow = 3;

    await flow.deleteClip(page, "clip-one");

    expect(page.clicks).toContain("Confirm");
  });

  test("is done without a window when the clip is gone", async () => {
    const page = new ScriptedFlowPage();

    page.asksToConfirmDelete = false;

    await flow.deleteClip(page, "clip-one");

    expect(page.clicks).toContain("Move to trash");
  });

  test("fails when the clip is still there", async () => {
    const page = new ScriptedFlowPage();

    page.refusesDelete = true;

    await expect(flow.deleteClip(page, "clip-one")).rejects.toThrow(
      "Flow did not confirm that the clip clip-one was deleted.",
    );
  });
});

describe("deleteProject", () => {
  test("confirms in a window that comes late", async () => {
    const page = new ScriptedFlowPage();

    page.readsBeforeConfirmWindow = 3;

    await flow.deleteProject(page);

    expect(page.clicks).toContain("Confirm");
  });

  test("fails when the project is still in the list", async () => {
    const page = new ScriptedFlowPage();

    page.refusesDelete = true;

    await expect(flow.deleteProject(page)).rejects.toThrow(
      "Flow did not confirm that the project was deleted.",
    );
  });

  test("does not trust an empty project list when nothing was confirmed", async () => {
    const page = new ScriptedFlowPage();

    page.asksToConfirmDelete = false;
    page.isProjectListEmpty = true;

    await expect(flow.deleteProject(page)).rejects.toThrow(
      "Flow did not confirm that the project was deleted.",
    );
  });
});
