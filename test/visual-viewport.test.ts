/** @vitest-environment jsdom */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useVisualViewport } from "@/hooks/useVisualViewport";

function Probe({ enabled = true }: { enabled?: boolean }) {
  return React.createElement("output", null, JSON.stringify(useVisualViewport(enabled)));
}

describe("visible viewport recovery", () => {
  let root: Root;
  let container: HTMLDivElement;
  let screen: EventTarget & { pageTop: number; pageLeft: number; width: number; height: number };

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 16));
    vi.stubGlobal("cancelAnimationFrame", window.clearTimeout);
    screen = Object.assign(new EventTarget(), { pageTop: 600, pageLeft: 0, width: 390, height: 844 });
    vi.stubGlobal("visualViewport", screen);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function read() {
    return JSON.parse(container.textContent!);
  }

  function flush() {
    act(() => vi.advanceTimersByTime(20));
  }

  it("follows document scrolling and keyboard panning/resizing", () => {
    act(() => root.render(React.createElement(Probe)));
    expect(read()).toEqual({ top: 600, left: 0, width: 390, height: 844 });
    Object.assign(screen, { pageTop: 840, pageLeft: 12, width: 366, height: 420 });
    act(() => {
      screen.dispatchEvent(new Event("scroll"));
      screen.dispatchEvent(new Event("resize"));
    });
    flush();
    expect(read()).toEqual({ top: 840, left: 12, width: 366, height: 420 });
  });

  it("remeasures after resume even when geometry settles without a resize event", () => {
    act(() => root.render(React.createElement(Probe)));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    screen.height = 0;
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    flush();
    expect(read().height).toBe(844);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    flush();
    screen.height = 780;
    act(() => vi.advanceTimersByTime(120));
    expect(read().height).toBe(780);
    screen.pageTop = 900;
    act(() => vi.advanceTimersByTime(250));
    expect(read().top).toBe(900);
  });

  it("recovers on pageshow and rotation while ignoring transient invalid geometry", () => {
    act(() => root.render(React.createElement(Probe)));
    Object.assign(screen, { height: 0, pageTop: Number.NaN });
    act(() => screen.dispatchEvent(new Event("resize")));
    flush();
    expect(read()).toEqual({ top: 600, left: 0, width: 390, height: 844 });
    Object.assign(screen, { pageTop: 400, width: 844, height: 390 });
    act(() => window.dispatchEvent(new Event("orientationchange")));
    flush();
    expect(read()).toEqual({ top: 400, left: 0, width: 844, height: 390 });
    screen.pageTop = 450;
    act(() => window.dispatchEvent(new Event("pageshow")));
    flush();
    expect(read().top).toBe(450);
  });

  it("falls back to the window rectangle without VisualViewport support", () => {
    vi.stubGlobal("visualViewport", undefined);
    vi.stubGlobal("scrollY", 250);
    act(() => root.render(React.createElement(Probe)));
    expect(read()).toEqual({ top: 250, left: window.scrollX, width: window.innerWidth, height: window.innerHeight });
    vi.stubGlobal("scrollY", 500);
    act(() => window.dispatchEvent(new Event("scroll")));
    flush();
    expect(read().top).toBe(500);
  });

  it("removes event handlers and delayed measurements when disabled or unmounted", () => {
    const remove = vi.spyOn(screen, "removeEventListener");
    act(() => root.render(React.createElement(Probe)));
    act(() => window.dispatchEvent(new Event("pageshow")));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    act(() => root.render(React.createElement(Probe, { enabled: false })));
    expect(read()).toBeNull();
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });
});
