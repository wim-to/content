import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { giveFocusBack, menuKeys } from "./ui/focus";
import { useEscape } from "./ui/useEscape";

/** One entry of a row's menu (#221). */
export interface RowMenuItem {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}

const LONG_PRESS_MS = 500;
const MOST_MOVED = 10;

/**
 * A row's menu (#221), as on Android's long press: right-click, or press and hold on a touch
 * screen, opens it where the pointer is. Escape, Tab or a click elsewhere closes it.
 */
export function WithRowMenu({ items, children }: { items: RowMenuItem[]; children: React.ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const from = useRef({ x: 0, y: 0 });
  const opened = useRef(false);
  // Only the menu: not the article behind it too.
  useEscape(at !== null, () => setAt(null));
  useEffect(() => {
    if (!at) return;
    // Tab leaves the menu: it closes, as a menu does, and never stays open behind what has focus.
    const close = (e: KeyboardEvent) => e.key === "Tab" && setAt(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [at]);
  const menu = useRef<HTMLDivElement>(null);
  // Kept inside the window, whatever its size (long labels, larger text).
  useLayoutEffect(() => {
    const el = menu.current;
    if (!at || !el) return;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8))}px`;
    return () => {
      if (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)) giveFocusBack(el);
    };
  }, [at]);
  if (items.length === 0) return <>{children}</>;
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        setAt({ x: e.clientX, y: e.clientY });
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") return;
        opened.current = false;
        const { clientX: x, clientY: y } = e;
        from.current = { x, y };
        timer.current = setTimeout(() => {
          opened.current = true;
          setAt({ x, y });
        }, LONG_PRESS_MS);
      }}
      onPointerUp={cancel}
      // A finger never lies quite still.
      onPointerMove={(e) => Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > MOST_MOVED && cancel()}
      onPointerCancel={cancel}
      onClickCapture={(e) => {
        // The click that ends a long press doesn't also open the article.
        if (opened.current) {
          e.preventDefault();
          e.stopPropagation();
          opened.current = false;
        }
      }}
    >
      {children}
      {at ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAt(null)} onContextMenu={(e) => (e.preventDefault(), setAt(null))} aria-hidden="true" />
          <div
            role="menu"
            ref={menu}
            onKeyDown={menuKeys}
            className="fixed z-70 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] min-w-[min(12rem,calc(100vw-1rem))] overflow-y-auto rounded-md border bg-card p-1 shadow-md"
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                autoFocus={item === items[0]}
                onClick={() => {
                  setAt(null);
                  item.onClick();
                }}
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
