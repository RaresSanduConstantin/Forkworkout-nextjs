import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cli = resolve(dirname(require.resolve("@playwright/mcp/package.json")), "cli.js");

// Resolve the pinned browser automatically instead of hard-coding a machine's
// cache path or attaching to the user's normal browser and its stored data.
process.chdir(root);
process.argv = [process.execPath, cli,
  "--isolated",
  "--executable-path", chromium.executablePath(),
  "--caps", "vision",
  "--viewport-size", "1440x900",
  "--output-dir", resolve(root, "artifacts/browser/mcp"),
  ...process.argv.slice(2),
];
// Keep stdout exclusively for the MCP protocol, including when started by npm.
await import(pathToFileURL(cli).href);
