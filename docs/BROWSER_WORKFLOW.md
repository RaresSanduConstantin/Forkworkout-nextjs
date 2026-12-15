# Browser inspection and screenshots

ForkWorkout includes permanent Playwright tooling for local design work. Agents
can open routes, click controls, inspect page structure and layout, and capture
screenshots. VS Code also has an integrated browser for previewing the app in
an editor tab.

## First setup on a new machine

Use Node 20 or newer, then run:

```sh
npm install
npm run browser:install
```

Install the recommended **Playwright Test for VS Code** extension, published by
Microsoft (`ms-playwright.playwright`). It is already installed on the current
machine. The project pins `@playwright/test` and `@playwright/mcp` in
`package.json`; Chromium is installed in Playwright's browser cache rather than
committed to Git. `browser:install` also installs WebKit for the iPhone browser
project; this is desktop WebKit with iPhone emulation, not an installed iOS app.

## Preview inside VS Code

Open **Run and Debug**, select one of these configurations, and press **F5**:

- **ForkWorkout: Preview running app inside VS Code** opens `/app` on port 3000.
  Use this when `npm run dev` is already running.
- **ForkWorkout: Start app and preview inside VS Code** starts the dev server
  on port 3000, then opens the app in an integrated browser tab. Use this when
  no development server is running.

You can navigate to `/nutrition`, `/history`, or any other route in that tab.
The built-in **Browser: Open Integrated Browser** command is another entry
point. These configurations use current VS Code's `editor-browser` debugger
and `openIntegratedBrowser` action.

The Playwright extension adds a Testing sidebar with the mobile, tablet,
desktop, and iPhone projects. Enable **Show Browser** there to watch checks execute, or use
the trace viewer to inspect a failed check.

## Ask an agent

Example request:

> Open the nutrition page, switch to Suggested Recipes, and inspect its layout
> on mobile and desktop. Take screenshots, look at them, and fix any spacing or
> overflow problems you find.

`AGENTS.md` points future agents to this workflow. Two routes are available:

1. **Playwright MCP**, for interactive agent control. `.codex/config.toml`
   registers the project-scoped server for trusted Codex sessions, and
   `.vscode/mcp.json` registers it for VS Code's MCP clients. Both use
   `scripts/playwright-mcp.mjs`, which resolves the installed Chromium path and
   starts an isolated browser. Screenshots go in `artifacts/browser/mcp/` when
   no explicit filename is supplied.
2. **The screenshot CLI**, when browser MCP tools are unavailable in the current
   agent session. This works from a terminal without a separate MCP connection.
   Agents can inspect the resulting PNG with their image-viewing tool.

After initially adding the MCP configuration, restart the Codex extension or
start a new agent session so it loads the server. `codex mcp list` from this
project verifies the registration. Client trust/approval prompts still follow
that client's settings; this setup does not change those permissions.

The integrated VS Code browser and the Playwright-controlled browser are
separate views. Playwright's headed mode opens its own Chromium window;
screenshots can be viewed directly in VS Code. This setup does not attach to
your everyday browser or reuse its workouts, cookies, or nutrition logs.

## Capture screenshots

Start the app once if it is not already running:

```sh
npm run dev
```

Then capture a route or a particular tab:

```sh
npm run browser:screenshot -- --path /nutrition --tab "Suggested Recipes" --viewport mobile
npm run browser:screenshot -- --path /nutrition --tab "Suggested Recipes" --viewport desktop --theme dark
npm run browser:screenshot -- --path / --viewport tablet --full-page
```

The default sizes are mobile **390×844**, tablet **768×1024**, and desktop
**1440×900**. Pass `--headed` to see the browser during capture, `--output` to
choose a PNG filename, or `--wait-for` with a selector for a specific UI state.
Run `npm run browser:screenshot -- --help` for all options.

To interact manually in a fresh Playwright browser:

```sh
npm run browser:open -- --path /nutrition --viewport mobile
```

Close its window or press Ctrl+C when finished. Browser opening and screenshots
expect an already running app; they report a useful error when it is absent.

Every screenshot gets a neighboring JSON file containing the page title, URL,
viewport, horizontal-overflow measurement, browser errors, and failed requests.
These are inspection artifacts rather than automatic pixel-comparison baselines.
`artifacts/browser/`, `playwright-report/`, and `test-results/` are ignored by Git.

## Run browser checks

```sh
npm run test:e2e
npm run test:e2e -- --project=mobile
npm run test:e2e -- --project=iphone e2e/workout-viewport.spec.ts
npm run test:e2e:headed
npm run test:e2e:ui
npm run test:e2e:report
```

The default browser suite reuses the app on port 3000, or starts and later stops
its own dev server when that port is free. It runs one worker to avoid needless
load on the development server. A supplied `PLAYWRIGHT_BASE_URL` targets an
already running server and disables automatic startup:

```sh
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3105 npm run test:e2e
```

`--base-url` on the screenshot CLI takes precedence over that environment
variable. The existing `npm test` command still runs Vitest; browser tests live
separately under `e2e/`.

The initial browser check opens Suggested Recipes, searches for a known recipe,
checks tab labels and tap targets, opens its actual image and batch/nutrition
details, and verifies focus returns when the dialog closes. Each viewport
attaches screenshots to the HTML report. Failures retain a screenshot, video,
and trace.

Workout viewport checks seed workouts in fresh browser contexts, then exercise
rest dialogs, minimized timers, scrolling, keyboard-sized visible viewports,
rotation, resume events, and superset round transitions. They simulate viewport
geometry and lifecycle events; physical iPhone home-screen QA is still needed
for WebKit compositor behavior. See `docs/WORKOUT_VIEWPORT_QA.md`.

## Working conventions

- Reuse a running development server. Do not start a second server against the
  same `.next` directory or run a production build while it is in use. For
  production/PWA checks, use a separate checkout/copy and an explicit base URL.
- Browser tools use fresh contexts. To inspect a populated state, create data
  through the app UI or use an explicitly supplied test fixture; do not copy
  the user's normal browser profile or reset their data.
- Capture the affected state, not just the landing page. For a dialog or live
  workout, navigate to that state before taking the screenshot.
- When comparing a design change, use `--output artifacts/browser/before.png`
  and `--output artifacts/browser/after.png` to keep both captures.
- Inspect the actual PNG before claiming a visual result. Automated overflow
  checks cannot replace looking at the layout.
- Emulator checks do not replace physical-phone camera, audio, or installed-PWA
  checks.

If the page stays on **Loading your workout data…** and browser requests show
404s for `/_next/static/` JavaScript, restart the development server. A build
sharing its `.next` directory can leave stale files; clearing user storage is
not a remedy for missing scripts.

## Verified on 2026-12-15

- Installed Playwright Test 1.66.0, Playwright MCP 0.0.87, matching Chromium,
  and Microsoft's Playwright VS Code extension 1.1.19.
- Confirmed `codex mcp list` reads the project registration.
- Connected an MCP client and exercised actual navigation, resizing, recipe-tab
  interaction, screenshot creation, and browser cleanup.
- Captured and inspected mobile/light and desktop/dark screenshots with the CLI;
  both reports had no page errors or horizontal overflow.
- All three responsive browser projects passed, alongside 376 Vitest tests,
  TypeScript checking, and focused ESLint.

## Official references

- [VS Code integrated browser](https://code.visualstudio.com/docs/debugtest/integrated-browser)
- [Playwright VS Code extension](https://playwright.dev/docs/getting-started-vscode)
- [Microsoft Playwright MCP](https://github.com/microsoft/playwright-mcp)
- [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
