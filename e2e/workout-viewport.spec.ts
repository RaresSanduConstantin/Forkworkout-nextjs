import { expect, test, type Page } from "@playwright/test";
import type { ActiveSession, Workout } from "../lib/types";

type ScreenState = { width: number; height: number; offset: number };
declare global {
  interface Window {
    workoutViewportTest: {
      screen: ScreenState;
      visible: boolean;
      update: (screen: Partial<ScreenState>, event?: "resize" | "scroll") => void;
      resume: () => void;
    };
  }
}

async function openWorkout(page: Page, superset = false) {
  const workout: Workout = {
    id: "viewport-regression",
    title: "Viewport regression workout",
    rest: "120",
    exercises: Array.from({ length: 4 }, (_, index) => ({
      id: `viewport-exercise-${index}`,
      name: ["Squat", "Bench Press", "Row", "Lunge"][index],
      superset: superset && index < 2 ? "A" : undefined,
      sets: Array.from({ length: 4 }, (_, set) => ({ id: `set-${index}-${set}`, reps: 8, value: "40", unit: "kg" })),
    })),
  };
  await page.addInitScript(({ fixture, size }) => {
    // Only the fresh browser context receives fixture data; never a user profile.
    localStorage.setItem("workouts", JSON.stringify([fixture]));
    localStorage.setItem("forkworkout:settings", JSON.stringify({ restSound: false, restVibration: false }));
    // Init scripts run before the viewport meta tag; innerWidth can still be
    // the browser's default 980px layout width at that point.
    const screen = { width: size.width, height: size.height, offset: 0 };
    const control = {
      screen,
      visible: true,
      update(next: Partial<ScreenState>, event?: "resize" | "scroll") {
        Object.assign(screen, next);
        if (event) visualViewport!.dispatchEvent(new Event(event));
      },
      resume() {
        control.visible = true;
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pageshow"));
      },
    };
    window.workoutViewportTest = control;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => control.visible ? "visible" : "hidden" });
    Object.defineProperties(visualViewport!, {
      pageTop: { configurable: true, get: () => scrollY + screen.offset },
      pageLeft: { configurable: true, get: () => scrollX },
      width: { configurable: true, get: () => screen.width },
      height: { configurable: true, get: () => screen.height },
    });
  }, { fixture: workout, size: page.viewportSize()! });
  await page.goto(`/start-workout/${workout.id}`);
  await expect(page.getByRole("heading", { name: workout.title, exact: true })).toBeVisible();
}

async function assertVisibleScreen(page: Page, dialog = true) {
  await expect.poll(() => page.evaluate((checkDialog) => {
    const { screen } = window.workoutViewportTest;
    const bottom = screen.offset + screen.height;
    const bar = document.querySelector('[aria-label="Workout actions"]')!.getBoundingClientRect();
    const modal = document.querySelector("[data-rest-timer-dialog]")?.getBoundingClientRect();
    return {
      barAtBottom: Math.abs(bar.bottom - bottom) < 2,
      barFits: bar.top >= screen.offset && bar.left >= -1 && bar.right <= screen.width + 1,
      dialogFits: !checkDialog || Boolean(modal && modal.top >= screen.offset - 1 && modal.bottom <= bottom + 1 && modal.left >= -1 && modal.right <= screen.width + 1),
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  }, dialog)).toEqual({ barAtBottom: true, barFits: true, dialogFits: true, overflow: false });
}

async function savedSession(page: Page): Promise<ActiveSession> {
  return page.evaluate(() => JSON.parse(localStorage.getItem("forkworkout:active-session")!));
}

test("rest and finish controls recover after keyboard, scroll, rotation and app resume", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openWorkout(page);
  const set = page.locator('[data-session-set="0-2"]');
  await set.getByRole("spinbutton", { name: "Reps for set 3", exact: true }).focus();
  // Safari touch buttons can leave the number input focused when the tap fires.
  await set.getByRole("button", { name: "Mark set done", exact: true }).dispatchEvent("click");
  const rest = page.locator("[data-rest-timer-dialog]");
  await expect(rest).toBeVisible();
  await expect(rest.getByRole("heading", { name: "Rest Time" })).toBeFocused();
  await assertVisibleScreen(page);
  const deadline = (await savedSession(page)).restTimer!.endsAt;

  // Simulate the visual screen shrinking/panning independently of layout size.
  await page.evaluate(() => window.workoutViewportTest.update({ height: 420, offset: 45 }, "resize"));
  await assertVisibleScreen(page);
  await page.evaluate(() => {
    window.workoutViewportTest.visible = false;
    document.dispatchEvent(new Event("visibilitychange"));
    window.workoutViewportTest.update({ height: innerHeight, offset: 0 });
    window.workoutViewportTest.resume();
  });
  await assertVisibleScreen(page);
  expect((await savedSession(page)).restTimer!.endsAt).toBe(deadline);
  expect((await savedSession(page)).exercises[0].sets[2].status).toBe("done");
  await testInfo.attach("rest-after-resume", { body: await page.screenshot({ path: `artifacts/browser/workout-rest-${testInfo.project.name}.png`, animations: "disabled" }), contentType: "image/png" });

  await rest.getByRole("button", { name: "Minimize", exact: true }).click();
  await expect(rest).toBeHidden();
  await expect(set.getByRole("button", { name: "Set done — tap to undo", exact: true })).toBeFocused();
  await page.evaluate(() => scrollTo(0, 1000));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500);
  await assertVisibleScreen(page, false);
  const pill = page.getByRole("button", { name: "Reopen rest timer", exact: true });
  await expect(pill).toBeVisible();
  await pill.click();
  await expect(rest).toBeVisible();
  await assertVisibleScreen(page);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => {
    window.workoutViewportTest.update({ width: innerWidth, height: innerHeight, offset: 0 });
    dispatchEvent(new Event("orientationchange"));
  });
  await assertVisibleScreen(page);
  await testInfo.attach("rest-landscape", { body: await page.screenshot({ path: `artifacts/browser/workout-rest-landscape-${testInfo.project.name}.png`, animations: "disabled" }), contentType: "image/png" });

  // A suspended timer must use its absolute deadline as soon as the app resumes.
  await page.clock.setSystemTime(deadline + 1000);
  await page.evaluate(() => window.workoutViewportTest.resume());
  await expect(rest).toBeHidden();
  await expect.poll(async () => (await savedSession(page)).restTimer).toBeNull();
  await assertVisibleScreen(page, false);
  await page.getByRole("button", { name: "Finish Workout", exact: true }).click();
  const finish = page.getByRole("dialog", { name: "Finish workout?", exact: true });
  await expect(finish).toBeVisible();
  await finish.getByRole("button", { name: "Keep going", exact: true }).click();
  await expect(finish).toBeHidden();
  expect((await savedSession(page)).exercises[0].sets[2].status).toBe("done");
  expect(errors).toEqual([]);
});

test("supersets wait until rest closes before scrolling to the next round", async ({ page }) => {
  await openWorkout(page, true);
  const first = page.locator('[data-session-set="0-0"]');
  const second = page.locator('[data-session-set="1-0"]');
  await first.getByRole("button", { name: "Mark set done", exact: true }).click();
  await expect(page.locator("[data-rest-timer-dialog]")).toBeHidden();
  await second.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const original = Element.prototype.scrollIntoView;
    // Record application scroll requests, independently of browser auto-focus.
    Object.assign(window, { sessionScrolls: [] });
    Element.prototype.scrollIntoView = function (options) {
      (window as unknown as { sessionScrolls: string[] }).sessionScrolls.push(this.getAttribute("data-session-set") ?? "other");
      original.call(this, options);
    };
  });
  await second.getByRole("button", { name: "Mark set done", exact: true }).click();
  const rest = page.locator("[data-rest-timer-dialog]");
  await expect(rest).toBeVisible();
  // Allow the previously scheduled double-animation-frame scroll to execute.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  expect(await page.evaluate(() => (window as unknown as { sessionScrolls: string[] }).sessionScrolls)).toEqual([]);
  await rest.getByRole("button", { name: "Skip Rest", exact: true }).click();
  await expect(rest).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sessionScrolls: string[] }).sessionScrolls)).toContain("0-1");
  await assertVisibleScreen(page, false);
});
