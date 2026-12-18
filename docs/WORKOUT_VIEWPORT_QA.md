# Live workout viewport regression

Reported symptom: in an iPhone home-screen app, completing a set and then
scrolling or locking/unlocking the phone can leave Finish Workout halfway up
the screen and the rest dialog partly outside it.

## Relevant behavior

- The live session uses an absolute rest deadline and existing persistence keys.
- Cancel/Finish Workout and the rest pill use native `position: fixed`, portaled
  to the body, with safe-area padding. Their position does not depend on scroll
  listeners or document coordinates. Page padding reserves space for both at
  the end of long workouts; primary actions and pill controls have 44px targets.
- Completing a set dismisses an active editor and starts rest minimized. The
  workout remains scrollable. Tapping the pill opens the full timer; minimizing,
  Escape, or dismissing it keeps the countdown running and returns focus to the
  pill without scrolling or reopening the keyboard.
- Only the expanded rest dialog follows the VisualViewport rectangle in
  document coordinates, including resize, orientation, and resume recovery.
  Hidden/zero-sized measurements are ignored.
- Superset navigation can scroll to the next round while rest is minimized.
  Scrolling still waits for an expanded dialog's scroll lock to close.
- A resumed timer checks its deadline immediately rather than waiting for its
  next interval callback.

The earlier implementation positioned bottom controls absolutely from
VisualViewport measurements. That did not resolve the reported physical-phone
scrolling behavior and has been replaced by fixed positioning and minimized
rest by default. Emulated browser checks do not reproduce the installed iOS
app's compositor or a physical keyboard.

## Automated checks

```sh
npm test
npm run browser:install
npm run test:e2e -- e2e/workout-viewport.spec.ts
```

`test/visual-viewport.test.ts` checks keyboard panning, document scrolling,
invalid measurements, delayed resume geometry, rotation, fallback behavior,
and cleanup. `e2e/workout-viewport.spec.ts` uses fresh-context fixture data and
controlled VisualViewport geometry on Chromium and WebKit. It checks fixed
action-bar bounds, minimized rest without a scroll lock, expanded modal bounds,
focus, session/deadline preservation after reload, timer adjustment/expiration,
and superset scrolling. Repeated scrolling at the document bottom must not
increase the page height. Screenshots are attached to the browser report.

## Physical iPhone home-screen check

Use the deployed production app after it has loaded the updated assets. Keep
existing workout data; there is no need to uninstall the app or clear storage.

1. Start a workout with enough exercises/sets to scroll and a 60–120 second rest.
2. Edit reps or weight with the keyboard, then mark the set done. Check that the
   keyboard dismisses, the rest pill appears above the fixed bar, and no modal
   opens. Scroll to the very bottom and keep swiping: the last controls should
   stay reachable, and the bar/pill should stay at the screen bottom.
3. Tap the pill, then scroll inside the rest dialog, lock the phone, unlock, and return to the app.
   Repeat with a short app switch and a longer lock spanning the rest deadline.
4. Minimize rest, scroll the workout, lock/unlock, then reopen rest. Finish
   Workout should stay at the screen bottom, and the timer should stay above it.
   Reload during rest and verify the same deadline and completed sets resume.
5. Skip rest and continue sets. Confirm the keyboard stays dismissed, set
   completion persists, and scrolling works normally.
6. With a superset, complete one round. Rest should begin minimized as the next
   round scrolls into view. Finish/cancel confirmation and workout saving should work.

If the problem returns, record the iOS version, whether a number input was
focused immediately before rest, and whether the timer was expanded/minimized.

## Verified on 2026-12-18

- All 389 Vitest tests, TypeScript, focused ESLint, and `git diff --check` passed.
- An isolated production/PWA build passed. All 32 browser cases passed against
  that build, including 12 workout cases across mobile, tablet, desktop, and
  iPhone WebKit.
- Inspected production mobile and desktop screenshots with the bar and pill at
  the document bottom, plus the expanded timer and finish confirmation. Opening
  and dismissing Finish Workout during minimized rest preserved the deadline.
  Screenshots are in `artifacts/browser/workout-*-production-*.png` and
  `artifacts/browser/workout-finish-with-minimized-rest-mobile.png`.
- Reload preserved completed sets and the rest deadline without opening a
  modal. No storage keys, persisted data shapes, or reconciliation rules changed.
- Physical iPhone home-screen scrolling and lock/unlock remain manual checks.

## Verified on 2026-12-15

- 381 Vitest tests passed, including five viewport recovery regressions.
- All 12 responsive browser checks passed on mobile, tablet, desktop, and
  iPhone WebKit. The eight workout checks were rerun with additional assertions
  for opening/dismissing Finish Workout after the rest deadline expired.
- TypeScript, focused ESLint, and an isolated production/PWA build passed.
- Inspected portrait iPhone, landscape iPhone, and desktop screenshots in
  `artifacts/browser/workout-rest-*.png`. A native, unmodified VisualViewport
  was also inspected in WebKit. Physical home-screen lock/unlock validation
  remains a follow-up on the deployed version.
