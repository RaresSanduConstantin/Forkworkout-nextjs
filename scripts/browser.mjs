import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const viewports = {
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true },
  tablet: { width: 768, height: 1024, hasTouch: true },
  desktop: { width: 1440, height: 900 },
};

const help = `Usage: npm run browser:screenshot -- [options]
       npm run browser:open -- [options]

  --path /nutrition          App route (default: /app)
  --tab "Suggested Recipes"  Select a tab after opening the route
  --viewport mobile          mobile, tablet, or desktop (default: desktop)
  --theme dark               light or dark (default: light)
  --full-page                Capture the whole page instead of the viewport
  --output path.png          Screenshot path (default: artifacts/browser/...)
  --base-url http://...      Override PLAYWRIGHT_BASE_URL or localhost:3000
  --wait-for "selector"      Wait for a specific element before capturing
  --headed                  Show the browser during a screenshot run

Start the app with npm run dev first, or point --base-url at a running app.
Each run uses a fresh browser context with its own local app data.
`;

async function main() {
  const command = process.argv[2];
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      path: { type: "string", default: "/app" },
      tab: { type: "string" },
      viewport: { type: "string", default: "desktop" },
      theme: { type: "string", default: "light" },
      "full-page": { type: "boolean", default: false },
      output: { type: "string" },
      "base-url": { type: "string" },
      "wait-for": { type: "string" },
      headed: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) { console.log(help); return; }
  if (!["open", "screenshot"].includes(command)) throw new Error(help);
  if (!Object.hasOwn(viewports, values.viewport)) throw new Error("Choose --viewport mobile, tablet, or desktop.");
  if (!["light", "dark"].includes(values.theme)) throw new Error("Choose --theme light or dark.");
  if (!values.path.startsWith("/") || values.path.startsWith("//")) throw new Error("--path must be an app route beginning with a single /.");
  const baseURL = new URL(values["base-url"] ?? process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000");
  if (!["http:", "https:"].includes(baseURL.protocol)) throw new Error("The app URL must use HTTP or HTTPS.");
  const url = new URL(values.path, baseURL);
  if (url.origin !== baseURL.origin) throw new Error("--path must stay on the configured app origin.");
  const preset = viewports[values.viewport];
  const browser = await chromium.launch({ headless: command !== "open" && !values.headed });
  const closeBrowser = () => { void browser.close(); };
  process.once("SIGINT", closeBrowser);
  process.once("SIGTERM", closeBrowser);
  try {
    const context = await browser.newContext({
      viewport: { width: preset.width, height: preset.height },
      isMobile: preset.isMobile ?? false,
      hasTouch: preset.hasTouch ?? false,
      colorScheme: values.theme,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("requestfailed", (request) => failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
    await page.goto(url.href, { waitUntil: "load", timeout: 60_000 }).catch((error) => {
      throw new Error(`Could not open ${url.href}. Start npm run dev or pass --base-url for a running app. ${error.message}`);
    });
    await page.getByText("Loading your workout data…", { exact: true }).waitFor({ state: "hidden" });
    if (values.tab) await page.getByRole("tab", { name: values.tab, exact: true }).click();
    if (values["wait-for"]) await page.locator(values["wait-for"]).waitFor({ state: "visible" });
    // Let lazy tabs finish rendering before screenshot/layout measurement.
    await page.getByText("Loading suggested recipes…", { exact: true }).waitFor({ state: "hidden" });
    await page.evaluate(async (fullPage) => {
      await document.fonts.ready;
      const visibleImages = [...document.images].filter((image) => {
        const box = image.getBoundingClientRect();
        return fullPage || (box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight);
      });
      if (fullPage) visibleImages.forEach((image) => { image.loading = "eager"; });
      await Promise.all(visibleImages.map((image) => image.decode().catch(() => undefined)));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, values["full-page"]);
    if (command === "open") {
      page.once("close", closeBrowser);
      console.log(`Opened ${url.href} (${values.viewport}, ${values.theme}). Close the browser or press Ctrl+C to finish.`);
      await new Promise((done) => { if (!browser.isConnected()) done(); else browser.once("disconnected", done); });
      return;
    }
    const slug = `${url.pathname}-${values.tab ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "home";
    const screenshot = resolve(root, values.output ?? `artifacts/browser/${slug}-${values.viewport}-${values.theme}.png`);
    if (!screenshot.toLowerCase().endsWith(".png")) throw new Error("Use a .png screenshot output path.");
    await mkdir(dirname(screenshot), { recursive: true });
    await page.screenshot({ path: screenshot, fullPage: values["full-page"], animations: "disabled" });
    const layout = await page.evaluate(() => ({
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    }));
    const report = {
      url: url.href, viewport: values.viewport, theme: values.theme,
      screenshot, title: await page.title(), layout, pageErrors, consoleErrors, failedRequests,
    };
    const reportPath = screenshot.replace(/\.png$/i, ".json");
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ screenshot, report: reportPath, layout, pageErrors }, null, 2));
  } finally {
    process.off("SIGINT", closeBrowser);
    process.off("SIGTERM", closeBrowser);
    await browser.close();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
