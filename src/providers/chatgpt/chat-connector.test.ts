import { describe, expect, test } from "vitest";
import { createIdleTab } from "../../browser/idle-tab.ts";
import { turnOnChatConnector } from "./chat-connector.ts";

describe("turnOnChatConnector", () => {
  test("turns the connector on from the plus menu", async () => {
    const clicks: string[][] = [];
    const chosen: string[] = [];
    let reads = 0;
    const page = createIdleTab({
      async clickFirst(selectors) {
        clicks.push([...selectors]);

        return true;
      },
      async evaluate(browserFunction, argument) {
        if (browserFunction.name == "getComposerConnector") {
          reads += 1;

          if (reads == 1) {
            return "missing" as never;
          }

          return "shown" as never;
        }

        if (
          browserFunction.name == "clickConnectorButton" &&
          typeof argument == "string"
        ) {
          chosen.push(argument);

          return "clicked" as never;
        }

        return "missing" as never;
      },
    });

    await turnOnChatConnector(page, "Bridge");

    expect(chosen).toEqual(["Bridge"]);
    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toContain('button[aria-label="Add files and more"]');
  });

  test("leaves the connector alone when it is already on", async () => {
    const clicks: string[] = [];
    const page = createIdleTab({
      async clickFirst() {
        clicks.push("plus");

        return true;
      },
      async evaluate() {
        return "shown" as never;
      },
    });

    await turnOnChatConnector(page, "Bridge");

    expect(clicks).toEqual([]);
  });

  test("throws when the connector is missing from the plus menu", async () => {
    const steps: string[] = [];
    const page = createIdleTab({
      async clickFirst() {
        steps.push("plus");

        return true;
      },
      async evaluate(browserFunction) {
        steps.push(browserFunction.name);

        if (browserFunction.name == "clickConnectorButton") {
          return "missing" as never;
        }

        return "missing" as never;
      },
    });

    await expect(turnOnChatConnector(page, "Bridge")).rejects.toThrow(
      "Could not turn on Bridge in this chat.",
    );
    expect(steps).toEqual([
      "getComposerConnector",
      "plus",
      "clickConnectorButton",
      "dismissPlusMenu",
    ]);
  });
});
