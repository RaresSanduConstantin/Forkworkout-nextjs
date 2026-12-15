import * as React from "react";
import { cn } from "@/lib/utils";
import { ViewportAnchor } from "./ViewportAnchor";

/**
 * Sticky bottom action bar for thumb-reachable primary actions on mobile.
 * Pair with `<PageContainer hasBottomBar />` so content isn't obscured.
 */
export function BottomActionBar({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <ViewportAnchor
      {...props}
      className={cn(
        "z-40 border-t border-border bg-background/95 backdrop-blur",
        "pb-[env(safe-area-inset-bottom)]",
        className
      )}
    >
      <div className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 py-3">
        {children}
      </div>
    </ViewportAnchor>
  );
}
