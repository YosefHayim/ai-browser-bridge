// Saves the next file Chrome downloads into a chosen folder.
// Bridge attaches to Chrome without changing its download settings, so this
// changes them for one download and then puts Chrome's own setting back.

import { rename } from "node:fs/promises";
import { basename, join } from "node:path";
import type { CDPSession } from "playwright-core";
import { reserveFreeFilePath } from "@/common/free-file-path.ts";

const DOWNLOAD_WAIT_MILLISECONDS = 120_000;

interface FinishedDownload {
  temporaryName: string;
  fileName: string;
}

export async function saveNextDownload(
  chromeSession: CDPSession,
  directory: string,
  startDownload: () => Promise<void>,
): Promise<string> {
  await chromeSession.send("Browser.setDownloadBehavior", {
    behavior: "allowAndName",
    downloadPath: directory,
    eventsEnabled: true,
  });

  try {
    const [download] = await Promise.all([
      waitForDownload(chromeSession),
      startDownload(),
    ]);
    const wantedPath = join(directory, download.fileName);
    const savedPath = await reserveFreeFilePath(wantedPath);

    await rename(join(directory, download.temporaryName), savedPath);

    return savedPath;
  } finally {
    await chromeSession.send("Browser.setDownloadBehavior", {
      behavior: "default",
    });
  }
}

function waitForDownload(chromeSession: CDPSession): Promise<FinishedDownload> {
  return new Promise(function listenForDownload(resolve, reject) {
    let temporaryName = "";
    let fileName = "";

    const giveUpTimer = setTimeout(function giveUp() {
      reject(new Error("Chrome did not finish the download in 2 minutes."));
    }, DOWNLOAD_WAIT_MILLISECONDS);

    chromeSession.on(
      "Browser.downloadWillBegin",
      function rememberFirstDownload(started) {
        if (temporaryName.length > 0) {
          return;
        }

        temporaryName = started.guid;
        // The name comes from a web page, so keep only its last part.
        fileName = basename(started.suggestedFilename);
      },
    );

    chromeSession.on(
      "Browser.downloadProgress",
      function checkDownload(progress) {
        if (progress.guid != temporaryName) {
          return;
        }

        if (progress.state == "completed") {
          clearTimeout(giveUpTimer);
          resolve({ temporaryName, fileName });
        }

        if (progress.state == "canceled") {
          clearTimeout(giveUpTimer);
          reject(new Error("Chrome canceled the download."));
        }
      },
    );
  });
}
