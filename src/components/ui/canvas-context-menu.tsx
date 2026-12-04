"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion, motion, useIsPresent } from "motion/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Adapted from https://lab.xevrion.dev/r/context-menu.json for React Flow selection events.
export type MenuItem = {
  label: string;
  icon: React.ReactNode;
  // Shown inside the surface once the item is chosen.
  done?: string;
  disabled?: boolean;
  destructive?: boolean;
  // Draws a divider above the item.
  separated?: boolean;
};

const EDGE = 8;
const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export function CanvasContextMenu({
  x,
  y,
  items,
  onClose,
  onSelect,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: (returnFocus: boolean) => void;
  onSelect: (item: MenuItem) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const isPresent = useIsPresent();
  const reduceMotion = useReducedMotion();

  // Measures the real menu before the first paint, then flips it to the
  // other side of the pointer when it would overflow and shifts it inward
  // if even that does not fit. Written straight to the node, so placement
  // costs no extra render.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetWidth ignores the entering scale, so this is the settled size.
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const place = (at: number, size: number, max: number) => {
      const flipped = at + size > max - EDGE ? at - size : at;
      return Math.min(Math.max(flipped, EDGE), max - size - EDGE);
    };
    const left = place(x, w, vw);
    const top = place(y, h, vh);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    // Grows out of the pointer itself: the corner nearest it after a flip,
    // or the exact point when the menu had to shift.
    const ox = Math.min(Math.max(x - left, 0), w);
    const oy = Math.min(Math.max(y - top, 0), h);
    el.style.transformOrigin = `${ox}px ${oy}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus({
      preventScroll: true,
    });
  }, [x, y]);

  useEffect(() => {
    if (!isPresent) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose(false);
    };
    const dismiss = () => onClose(false);
    document.addEventListener("pointerdown", outside, true);
    // Capture catches scrolling in any container, not just the page.
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [isPresent, onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) =>
      list[(i + list.length) % list.length]?.focus({ preventScroll: true });
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at < 0 ? -1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Escape" || e.key === "Tab") onClose(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return createPortal(
    <motion.div
      ref={ref}
      role="menu"
      tabIndex={-1}
      aria-label="Actions"
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      // Leaving the menu clears the highlight, like a native menu.
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse")
          ref.current?.focus({ preventScroll: true });
      }}
      // Opens in 150ms from the pointer, leaves in 100ms on opacity alone:
      // the exit should never hold the eye.
      initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.95 }}
      animate={{
        opacity: 1,
        scale: 1,
        transition: { duration: 0.15, ease: EASE_OUT },
      }}
      exit={{ opacity: 0, transition: { duration: 0.1, ease: "easeOut" } }}
      className={cn(
        "fixed top-0 left-0 z-50 w-55 rounded-[14px] bg-background p-1.5 border shadow-lg outline-hidden",
        !isPresent && "pointer-events-none",
      )}
    >
      {items.map((item) => (
        <div key={item.label}>
          {item.separated && (
            <div role="separator" className="mx-2.5 my-1.5 h-px bg-border" />
          )}
          <Button variant="ghost"
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={item.disabled || undefined}
            onClick={() => {
              if (!item.disabled) onSelect(item);
            }}
            // Hover and keyboard share one highlight, so there is never a
            // second "current" item to reconcile.
            onPointerMove={(e) => {
              if (
                e.pointerType !== "touch" &&
                document.activeElement !== e.currentTarget
              ) {
                e.currentTarget.focus({ preventScroll: true });
              }
            }}
            // 8px items inside 6px padding keep the corners concentric with
            // the menu's 14px.
            className={cn(
              "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-hidden select-none",
              item.disabled
                ? "cursor-default text-muted-foreground opacity-60 focus:bg-foreground/[0.04]"
                : item.destructive
                  ? "text-destructive focus:bg-destructive/10"
                  : "text-foreground focus:bg-foreground/[0.06]",
            )}
          >
            <span aria-hidden className="size-4 shrink-0">
              {item.icon}
            </span>
            {item.label}
          </Button>
        </div>
      ))}
    </motion.div>,
    document.body,
  );
}

