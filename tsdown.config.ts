// Builds the npm package: the bridge command and the Chrome hold process it starts.

import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    main: "src/cli/main.ts",
    "hold-chrome": "src/chrome-hold/hold-chrome.ts",
  },
  platform: "node",
  format: "esm",
});
