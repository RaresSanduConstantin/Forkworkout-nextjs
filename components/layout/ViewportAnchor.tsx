"use client";

import * as React from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

/** Pins bottom controls to the viewport, outside transformed layout ancestors. */
export function ViewportAnchor({
  bottom = 0,
  children,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { bottom?: number | string }) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const content = (
    <div
      {...props}
      className={cn("fixed inset-x-0", className)}
      style={{ bottom, ...style }}
    >
      {children}
    </div>
  );
  // Escape layout/transform ancestors. No browser globals are read during SSR.
  return mounted ? createPortal(content, document.body) : content;
}
