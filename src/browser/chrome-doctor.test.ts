import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { diagnoseChrome, listChromeExecutablePaths } from "./chrome-doctor.ts";

describe("listChromeExecutablePaths", () => {
  test("uses the standard macOS install locations", () => {
    const executablePaths = listChromeExecutablePaths("darwin", {
      HOME: "/Users/ada",
    });

    expect(executablePaths).toContain(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    );
    expect(executablePaths).toContain(
      join(
        "/Users/ada",
        "Applications",
        "Google Chrome.app",
        "Contents",
        "MacOS",
        "Google Chrome",
      ),
    );
  });

  test("uses the standard Windows install locations", () => {
    const executablePaths = listChromeExecutablePaths("win32", {
      PROGRAMFILES: "C:\\Program Files",
      "PROGRAMFILES(X86)": "C:\\Program Files (x86)",
      LOCALAPPDATA: "C:\\Users\\Ada\\AppData\\Local",
    });

    expect(executablePaths).toContain(
      join(
        "C:\\Program Files",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    );
    expect(executablePaths).toContain(
      join(
        "C:\\Program Files (x86)",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    );
    expect(executablePaths).toContain(
      join(
        "C:\\Users\\Ada\\AppData\\Local",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    );
  });

  test("uses the standard Ubuntu and Linux install locations", () => {
    const executablePaths = listChromeExecutablePaths("linux", {});

    expect(executablePaths).toContain("/usr/bin/google-chrome");
    expect(executablePaths).toContain("/usr/bin/google-chrome-stable");
    expect(executablePaths).toContain("/opt/google/chrome/chrome");
  });
});

describe("diagnoseChrome", () => {
  test("reports the version of the first program that answers", () => {
    const chromeReport = diagnoseChrome(["/no/such/chrome", process.execPath]);

    expect(chromeReport.installedVersion).toBe(process.version);
    expect(chromeReport.guidanceLines[0]).toBe(`${process.version} found.`);
  });

  test("gives install guidance when no program answers", () => {
    const chromeReport = diagnoseChrome(["/no/such/chrome"]);

    expect(chromeReport.installedVersion).toBeUndefined();
    expect(chromeReport.guidanceLines[0]).toBe(
      "Google Chrome was not found in the usual locations.",
    );
  });
});
