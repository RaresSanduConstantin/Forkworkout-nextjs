"use client";

import { useEffect, useState } from "react";

/** Visible screen rectangle in document coordinates, including keyboard panning. */
export type VisibleViewport = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export function useVisualViewport(enabled = true): VisibleViewport | null {
  const [viewport, setViewport] = useState<VisibleViewport | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const visualViewport = window.visualViewport;
    let frame: number | null = null;
    let settleTimers: number[] = [];

    const measure = () => {
      frame = null;
      if (document.visibilityState === "hidden") return;
      const next = {
        top: visualViewport?.pageTop ?? window.scrollY,
        left: visualViewport?.pageLeft ?? window.scrollX,
        width: visualViewport?.width ?? window.innerWidth,
        height: visualViewport?.height ?? window.innerHeight,
      };
      // iOS can briefly report zero/invalid geometry while locking or rotating.
      // Retain the last usable position until the screen becomes measurable.
      if (!Object.values(next).every(Number.isFinite) || next.width <= 0 || next.height <= 0) return;
      setViewport((previous) => previous &&
        previous.top === next.top && previous.left === next.left &&
        previous.width === next.width && previous.height === next.height
        ? previous : next);
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(measure);
    };
    const resync = () => {
      settleTimers.forEach(window.clearTimeout);
      settleTimers = [];
      if (document.visibilityState === "hidden") return;
      schedule();
      // A standalone iPhone app may resume before WebKit has updated the screen
      // geometry, without a subsequent resize event. Recheck after it settles.
      settleTimers = [100, 350].map((delay) => window.setTimeout(schedule, delay));
    };

    measure();
    visualViewport?.addEventListener("resize", schedule);
    visualViewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("orientationchange", resync);
    window.addEventListener("pageshow", resync);
    window.addEventListener("focus", resync);
    document.addEventListener("visibilitychange", resync);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      settleTimers.forEach(window.clearTimeout);
      visualViewport?.removeEventListener("resize", schedule);
      visualViewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("orientationchange", resync);
      window.removeEventListener("pageshow", resync);
      window.removeEventListener("focus", resync);
      document.removeEventListener("visibilitychange", resync);
    };
  }, [enabled]);

  return enabled ? viewport : null;
}
