import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clamped, doubleTap, fitted, keyZoom, NO_ZOOM, transform, type Extent, type Zoom } from "@/lib/imageZoom";
import { t } from "@/lib/i18n";
import { Button } from "./ui/button";
import { giveFocusBack } from "./ui/focus";

type Point = { x: number; y: number };

/**
 * A picture from an article on its own, over the whole window on black, as on Android: pinch or
 * scroll to zoom in, drag to move around, double click or tap to zoom in or back out; with the
 * keyboard + and − zoom, 0 shows the whole picture and the arrows move it. Close, Escape or a click
 * beside the picture returns to the article.
 */
export function ImageViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Extent>({ width: window.innerWidth, height: window.innerHeight });
  const [picture, setPicture] = useState<Extent>({ width: 0, height: 0 });
  const [stored, setZoom] = useState<Zoom>(NO_ZOOM);
  const pointers = useRef(new Map<number, Point>());
  const moved = useRef(false);
  const beside = useRef(false);
  const shown = fitted(picture, screen);
  // Kept inside the window when it or the picture's size changes.
  const zoom = clamped(stored, shown, screen);
  const fromCentre = (x: number, y: number): Point => ({ x: x - screen.width / 2, y: y - screen.height / 2 });

  useEffect(() => {
    const onResize = () => setScreen({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Scrolling zooms; React's own wheel listener can't stop the page from scrolling, so it is added here.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = fromCentre(e.clientX, e.clientY);
      setZoom((z) => transform(clamped(z, shown, screen), Math.exp(-e.deltaY * 0.002), at, { x: 0, y: 0 }, shown, screen));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const centre = (list: Point[]): Point => ({ x: list.reduce((s, p) => s + p.x, 0) / list.length, y: list.reduce((s, p) => s + p.y, 0) / list.length });
  const spread = (list: Point[]) => (list.length < 2 ? 0 : Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y));

  const onPointerMove = (e: React.PointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const old = [...pointers.current.values()];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = [...pointers.current.values()];
    const from = centre(old);
    const to = centre(now);
    const factor = old.length >= 2 && spread(old) > 0 ? spread(now) / spread(old) : 1;
    if (Math.hypot(to.x - from.x, to.y - from.y) > 2 || factor !== 1) moved.current = true;
    setZoom((z) => transform(clamped(z, shown, screen), factor, fromCentre(to.x, to.y), { x: to.x - from.x, y: to.y - from.y }, shown, screen));
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
  };

  return (
    <D.Root open onOpenChange={(open) => !open && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black" />
        <D.Content
          className="fixed inset-0 z-50 focus:outline-none"
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            giveFocusBack(e.currentTarget as Element);
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const next = keyZoom(e.key, zoom, shown, screen);
            if (!next) return;
            e.preventDefault();
            setZoom(next);
          }}
        >
          <D.Title className="sr-only">{alt || t("viewImage")}</D.Title>
          <div
            ref={box}
            className="absolute inset-0 touch-none overflow-hidden select-none"
            onPointerDown={(e) => {
              if (pointers.current.size === 0) moved.current = false;
              // The box captures the pointer, so the click that follows is always on the box.
              beside.current = e.target === e.currentTarget;
              pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onDoubleClick={(e) => setZoom((z) => doubleTap(clamped(z, shown, screen), fromCentre(e.clientX, e.clientY), shown, screen))}
            onClick={(e) => {
              // A click beside the picture (not the end of a drag) closes it.
              if (!moved.current && beside.current && e.target === e.currentTarget && zoom.scale === 1) onClose();
            }}
          >
            <img
              src={src}
              alt={alt}
              referrerPolicy="no-referrer"
              draggable={false}
              onLoad={(e) => setPicture({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
              className="absolute top-1/2 left-1/2 max-w-none"
              style={{
                width: shown.width,
                height: shown.height,
                transform: `translate(-50%, -50%) translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
                cursor: zoom.scale > 1 ? "grab" : "zoom-in",
              }}
            />
          </div>
          <D.Close asChild>
            <Button variant="ghost" size="icon" aria-label={t("close")} title={t("close")} className="absolute top-3 left-3 bg-black/50 text-white hover:bg-black/70 hover:text-white">
              <X />
            </Button>
          </D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
