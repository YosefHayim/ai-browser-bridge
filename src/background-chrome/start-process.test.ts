import { describe, expect, test } from "vitest";
import { createProcessEnvironment } from "@/background-chrome/start-process.ts";

describe("createProcessEnvironment", () => {
  test("drops the webhook address and keeps the rest", () => {
    const commandEnvironment = {
      PATH: "/usr/bin",
      BRIDGE_WEBHOOK_URL: "https://hooks.example.com/secret",
    };

    expect(createProcessEnvironment(commandEnvironment)).toEqual({
      PATH: "/usr/bin",
    });
    expect(commandEnvironment.BRIDGE_WEBHOOK_URL).toBe(
      "https://hooks.example.com/secret",
    );
  });
});
