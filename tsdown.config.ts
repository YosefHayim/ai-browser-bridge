// Builds the npm package: the bridge command and the background Chrome process
// it starts. That process is built as hold-chrome, the name older versions use.

import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    main: "src/cli/main.ts",
    "hold-chrome": "src/background-chrome/process.ts",
  },
  platform: "node",
  format: "esm",
});
