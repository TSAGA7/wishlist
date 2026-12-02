import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

type Place = "below" | "above" | "right" | "left";

/**
 * Compact menu pinned to a real control. It flips above the dock and stays inside the viewport.
 */
export function AnchoredPopover({
  anchor,
  open,
  onClose,
  label,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; left: number; place: Place } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setBox(null);
      return;
    }
    const place = () => {
      const el = anchor.current;
      const pop = popRef.current;
      if (!el || !pop) return;
      const rect = el.getBoundingClientRect();
      const menu = pop.getBoundingClientRect();
      const gap = 8;
      const margin = 10;
      const dock = 92;
      const spaceBelow = window.innerHeight - rect.bottom - dock;
      const spaceAbove = rect.top - margin;
      const spaceRight = window.innerWidth - rect.right - margin;
      const spaceLeft = rect.left - margin;
      let next: Place = "below";
      let top = rect.bottom + gap;
      let left = rect.right - menu.width;
      if (spaceBelow >= menu.height + gap) {
        next = "below";
        top = rect.bottom + gap;
        left = rect.right - menu.width;
      } else if (spaceAbove >= menu.height + gap) {
        next = "above";
        top = rect.top - gap - menu.height;
        left = rect.right - menu.width;
      } else if (spaceRight >= menu.width + gap) {
        next = "right";
        left = rect.right + gap;
        top = rect.top;
      } else if (spaceLeft >= menu.width + gap) {
        next = "left";
        left = rect.left - gap - menu.width;
        top = rect.top;
      }
      top = Math.max(margin, Math.min(top, window.innerHeight - menu.height - margin));
      left = Math.max(margin, Math.min(left, window.innerWidth - menu.width - margin));
      setBox({ top, left, place: next });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, anchor, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      ref={popRef}
      className={`anchor-pop anchor-pop--${box?.place ?? "below"}`}
      role="menu"
      aria-label={label}
      style={box ? { top: box.top, left: box.left } : { top: 0, left: 0, visibility: "hidden" }}
    >
      {children}
    </div>,
    document.body,
  );
}
