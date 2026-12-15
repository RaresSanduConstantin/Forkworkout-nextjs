# Live workout viewport regression

Reported symptom: in an iPhone home-screen app, completing a set and then
scrolling or locking/unlocking the phone can leave Finish Workout halfway up
the screen and the rest dialog partly outside it.

## Relevant behavior

- The live session uses an absolute rest deadline and existing persistence keys.
- Bottom controls and the rest dialog follow the VisualViewport rectangle in
  document coordinates. Portaled, absolute positioning avoids relying on the
  browser's fixed-position layer after keyboard/app transitions.
- Resize, scroll, orientation, focus, pageshow, and visibility changes update
  that rectangle. Resume also schedules short rechecks because geometry may
  settle after the initial event. Hidden/zero-sized measurements are ignored.
- Completing a set dismisses an active editor; rest focuses its title without
  scrolling and returns focus to the completed-set button without a keyboard.
- Superset navigation updates the active exercise immediately, but scrolling
  waits until the rest dialog and its scroll lock have closed.
- A resumed timer checks its deadline immediately rather than waiting for its
  next interval callback.

This addresses likely triggers, not a confirmed reproduction of the original
physical-device bug. Related platform context:
[MDN VisualViewport](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport),
[WebKit fixed/sticky positioning report](https://bugs.webkit.org/show_bug.cgi?id=300523),
and [WebKit standalone resume report](https://bugs.webkit.org/show_bug.cgi?id=218983).

## Automated checks

```sh
npm test
npm run browser:install
npm run test:e2e -- e2e/workout-viewport.spec.ts
```

`test/visual-viewport.test.ts` checks keyboard panning, document scrolling,
invalid measurements, delayed resume geometry, rotation, fallback behavior,
and cleanup. `e2e/workout-viewport.spec.ts` uses fresh-context fixture data and
controlled VisualViewport geometry on Chromium and WebKit. It checks modal
and action-bar bounds, focus, session/deadline preservation, rest expiration,
and deferred superset scrolling. Screenshots are attached to the browser report.

## Physical iPhone home-screen check

Use the deployed production app after it has loaded the updated assets. Keep
existing workout data; there is no need to uninstall the app or clear storage.

1. Start a workout with enough exercises/sets to scroll and a 60–120 second rest.
2. Edit reps or weight with the keyboard, then mark the set done. Check that the
   keyboard dismisses and the complete rest dialog fits on screen.
3. Scroll inside the rest dialog, lock the phone, unlock, and return to the app.
   Repeat with a short app switch and a longer lock spanning the rest deadline.
4. Minimize rest, scroll the workout, lock/unlock, then reopen rest. Finish
   Workout should stay at the screen bottom, and the timer should stay above it.
5. Skip rest and continue sets. Confirm the keyboard stays dismissed, set
   completion persists, and scrolling works normally.
6. With a superset, complete one round. The next round should scroll into view
   after rest closes. Finish/cancel confirmation and workout saving should work.

If the problem returns, record the iOS version, whether a number input was
focused immediately before rest, and whether the timer was expanded/minimized.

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
