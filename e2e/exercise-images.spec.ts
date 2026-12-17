import { expect, test } from "@playwright/test";

test("an older cached exercise catalog cannot hide the local demonstration images", async ({ page }) => {
  const requests: string[] = [];
  await page.route("**/json/exercises.json*", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.href);
    if (url.searchParams.has("catalogVersion")) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const legacy = await response.json();
    for (const exercise of legacy.exercises) delete exercise.images;
    await route.fulfill({ response, json: legacy });
  });
  await page.goto("/exercises");
  await page.getByRole("textbox", { name: "Search exercises" }).fill("3/4 Sit-Up");
  await page.getByRole("button", { name: "How to do 3/4 Sit-Up", exact: true }).click();
  const image = page.getByRole("dialog").getByRole("img", { name: "3/4 Sit-Up demonstration 1", exact: true });
  await expect(image).toBeVisible();
  await image.evaluate(async (node) => (node as HTMLImageElement).decode());
  expect(requests.some((url) => new URL(url).searchParams.has("catalogVersion"))).toBe(true);
  expect(requests.every((url) => new URL(url).searchParams.has("catalogVersion"))).toBe(true);
});

test("exercise demonstrations use local images and show both complete poses", async ({ page }, testInfo) => {
  const imageRequests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (request.resourceType() === "image") imageRequests.push(request.url()); });
  await page.goto("/exercises");
  await page.getByRole("textbox", { name: "Search exercises" }).fill("3/4 Sit-Up");
  await page.getByRole("button", { name: "How to do 3/4 Sit-Up", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const image = dialog.getByRole("img", { name: "3/4 Sit-Up demonstration 1", exact: true });
  await expect(image).toBeVisible();
  await image.evaluate(async (node) => (node as HTMLImageElement).decode());
  const imageUrl = new URL((await image.getAttribute("src"))!, page.url());
  expect(imageUrl.origin).toBe(new URL(page.url()).origin);
  expect(imageUrl.pathname).toMatch(/^\/images\/exercises\/.*\.webp$/);
  expect(await image.evaluate((node) => getComputedStyle(node).objectFit)).toBe("contain");
  const next = dialog.getByRole("button", { name: "Next slide", exact: true });
  await expect(next).toBeEnabled();
  expect((await next.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await next.click();
  const second = dialog.getByRole("img", { name: "3/4 Sit-Up demonstration 2", exact: true });
  await second.evaluate(async (node) => (node as HTMLImageElement).decode());
  await expect(dialog.getByRole("button", { name: "Previous slide", exact: true })).toBeEnabled();
  await expect.poll(() => second.evaluate((node) => {
    const viewport = node.closest('[data-slot="carousel"]')!.querySelector('[data-slot="carousel-content"]')!.getBoundingClientRect();
    const frame = node.getBoundingClientRect();
    return Math.abs(frame.left - viewport.left) < 2 && Math.abs(frame.right - viewport.right) < 2;
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await testInfo.attach("local-exercise-demonstration", {
    body: await page.screenshot({ path: `artifacts/browser/exercise-images-${testInfo.project.name}.png`, animations: "disabled" }), contentType: "image/png",
  });
  expect(imageRequests.some((url) => url.includes("raw.githubusercontent.com"))).toBe(false);
  expect(imageRequests.some((url) => new URL(url).pathname === "/_next/image" &&
    new URL(url).searchParams.get("url")?.startsWith("/images/exercises/"))).toBe(false);
  expect(errors).toEqual([]);
});

test("renamed library exercises retain images and image failures keep instructions readable", async ({ page }) => {
  await page.addInitScript(() => {
    // Simulate an unsupported browser so the service worker cannot bypass
    // the deliberate page-level image failure. Normal caching is checked separately.
    delete Object.getPrototypeOf(navigator).serviceWorker;
    localStorage.setItem("forkworkout:custom-exercises", JSON.stringify([{
      name: "My source sit-up", sourceName: "3/4 Sit-Up", defaultUnit: "bw", custom: true,
      instructions: ["Follow my saved setup."], primaryMuscles: ["abdominals"], secondaryMuscles: [],
    }]));
  });
  await page.route("**/images/exercises/*.webp", (route) => route.abort());
  await page.goto("/exercises");
  await page.getByRole("textbox", { name: "Search exercises" }).fill("My source sit-up");
  await page.getByRole("button", { name: "How to do My source sit-up", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Demonstration image unavailable. You can still follow the instructions below.").first()).toBeVisible();
  await expect(dialog).toContainText("Follow my saved setup.");
});
