"use client";

import * as React from "react";
import { createPortal } from "react-dom";

import { useVisualViewport } from "@/hooks/useVisualViewport";
import { cn } from "@/lib/utils";

/** Keeps bottom controls on the visible screen when iOS changes its viewport. */
export function ViewportAnchor({
  bottom = 0,
  children,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { bottom?: number | string }) {
  const viewport = useVisualViewport();
  const inset = typeof bottom === "number" ? `${bottom}px` : bottom;
  const content = (
    <div
      {...props}
      className={cn("fixed inset-x-0", className)}
      style={{
        ...(viewport ? {
          // Document positioning avoids WebKit's stale fixed-position layer
          // after keyboard dismissal or resuming a home-screen app.
          position: "absolute",
          top: `calc(${viewport.top + viewport.height}px - ${inset})`,
          left: viewport.left,
          right: "auto",
          bottom: "auto",
          width: viewport.width,
          transform: "translateY(-100%)",
        } : { bottom }),
        ...style,
      }}
    >
      {children}
    </div>
  );
  // Escape layout/transform ancestors. No browser globals are read during SSR.
  return viewport ? createPortal(content, document.body) : content;
}
