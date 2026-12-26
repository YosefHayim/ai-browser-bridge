import { describe, expect, test } from "vitest";
import { createIdleTab } from "@/browser/idle-tab.ts";
import { runProjectAction } from "@/providers/chatgpt/projects/run-action.ts";

const bridgeProject = {
  gizmo: { id: "g-p-bridge", display: { name: "Bridge" } },
};

describe("runProjectAction", () => {
  test("a dry run shows the plan and moves no chat", async () => {
    const apiPaths: string[] = [];
    const page = createIdleTab({
      async evaluate(_browserFunction, argument) {
        const apiPath = readApiPath(argument);
        let listed: unknown[] = [{ id: "one", title: "Bridge notes" }];

        apiPaths.push(apiPath);

        if (apiPath.includes("/gizmos/")) {
          listed = [bridgeProject];
        }

        const http = {
          status: 200,
          bodyText: JSON.stringify({ items: listed }),
        };

        return { kind: "answered", http } as never;
      },
    });

    const projectReport = await runProjectAction(page, {
      name: "file",
      dryRun: true,
      scrolls: 1,
    });

    expect(projectReport.matches).toEqual([
      {
        chatId: "one",
        title: "Bridge notes",
        projectId: "g-p-bridge",
        projectName: "Bridge",
      },
    ]);
    expect(projectReport.moved).toEqual([]);
    expect(projectReport.notice).toBe("Dry run. Nothing was moved.");
    expect(apiPaths).toEqual([
      "/backend-api/gizmos/snorlax/sidebar",
      "/backend-api/conversations?offset=0&limit=100&order=updated",
    ]);
  });
});

function readApiPath(argument: unknown): string {
  if (typeof argument != "object" || argument == null) {
    return "";
  }

  const apiPath = Reflect.get(argument, "apiPath");

  if (typeof apiPath != "string") {
    return "";
  }

  return apiPath;
}
