import { Highlighter, NotebookPen, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createHighlight, resolver, type Anchor } from "@/lib/anchors";
import { barPlace } from "@/lib/barPlace";
import { playAll, playEmbed } from "@/lib/embedPlayer";
import { mark, pageText, selectedIn, unmark } from "@/lib/highlightDom";
import { t } from "@/lib/i18n";
import type { Highlight } from "@/lib/items";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

/**
 * The article's text with its highlights (#102), the same as the Android reader: select text and
 * pick Highlight or Note in the bar that appears over it; a highlight is a yellow mark (lighter and
 * underlined when only found roughly); click one to change its note or remove it.
 */
export function HighlightedText({
  html,
  className,
  style,
  highlights,
  onAdd,
  onOpen,
  onImage,
}: {
  html: string;
  className: string;
  style: React.CSSProperties;
  /** Null where the article can't be highlighted (no link). */
  highlights: Highlight[] | null;
  onAdd: (highlight: Highlight, withNote: boolean) => void;
  onOpen: (id: string) => void;
  /** A picture in the text was clicked: show it full screen. */
  onImage?: (src: string, alt: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const opensPictures = onImage != null;
  const [bar, setBar] = useState<{ x: number; y: number; shown: boolean; start: number; end: number } | null>(null);

  // The page, then the marks over it. The page itself only again when the article changes: a video in it goes on
  // playing while a passage is marked.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // Only once the text is in it: with it Chromium looks for the first letter again for everything it adds.
    el.removeAttribute("dir");
    el.innerHTML = html;
    el.dir = "auto";
    // Pictures that open full screen can be reached and opened with the keyboard too. One inside a
    // link is reached through its link, which keeps going where it points.
    if (opensPictures) {
      for (const img of el.querySelectorAll<HTMLImageElement>("img:not(.small)")) {
        if (img.closest("a")) continue;
        img.tabIndex = 0;
        img.setAttribute("role", "button");
        if (!img.alt) img.setAttribute("aria-label", t("viewImage"));
      }
    }
  }, [html, opensPictures]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    unmark(el);
    if (!highlights) return;
    const resolve = resolver(pageText(el).text);
    for (const h of highlights) {
      const anchor = resolve(h);
      if (anchor.kind !== "notFound") mark(el, anchor.start, anchor.end, h.id, anchor.kind === "approximate");
    }
  }, [html, highlights, opensPictures]);

  // Embeds with a player show it straight away, in their card's place (the owner's choice, 2026-11-02).
  // After the highlights, so their places in the text are those of the cards, as when they were made.
  useLayoutEffect(() => {
    const el = root.current;
    if (el) playAll(el);
  }, [html, opensPictures]);

  // The bar over a selection in the text.
  useEffect(() => {
    if (!highlights) return;
    const onSelection = () => {
      const el = root.current;
      const selection = document.getSelection();
      if (!el || !selection || selection.isCollapsed || selection.rangeCount === 0) return setBar(null);
      const range = selection.getRangeAt(0);
      const chosen = selectedIn(el, range);
      if (!chosen) return setBar(null);
      setBar({ ...barPlace(range.getBoundingClientRect(), window.innerHeight), ...chosen });
    };
    // The bar goes along with its text while the page scrolls.
    const onScroll = () => {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      const place = barPlace(selection.getRangeAt(0).getBoundingClientRect(), window.innerHeight);
      setBar((bar) => (bar ? { ...bar, ...place } : bar));
    };
    document.addEventListener("selectionchange", onSelection);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("selectionchange", onSelection);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [highlights]);

  const make = (withNote: boolean) => {
    const el = root.current;
    if (!el || !bar) return;
    const text = pageText(el).text;
    onAdd(createHighlight(text, bar.start, bar.end, crypto.randomUUID(), Date.now()), withNote);
    document.getSelection()?.removeAllRanges();
    setBar(null);
  };

  return (
    <>
      {/* Before the text: after it, it would be part of a selection that ends just past the last paragraph. */}
      {bar ? (
        <div
          role="toolbar"
          aria-label={t("highlightsTitle")}
          className="fixed z-30 flex -translate-x-1/2 -translate-y-full gap-1 rounded-lg border bg-card p-1 shadow-lg"
          style={{ left: `clamp(min(8.5rem, 50vw), ${bar.x}px, max(100vw - 8.5rem, 50vw))`, top: bar.y, visibility: bar.shown ? undefined : "hidden" }}
          // Keeps the selection while a button is pressed.
          onMouseDown={(e) => e.preventDefault()}
        >
          <Button variant="ghost" size="sm" onClick={() => make(false)}>
            <Highlighter />
            {t("highlightAction")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => make(true)}>
            <NotebookPen />
            {t("note")}
          </Button>
        </div>
      ) : null}
      <div
        ref={root}
        className={className}
        style={style}
        onKeyDown={(e) => {
          // Enter or Space on a picture reached with Tab, as a click on it.
          const img = e.target as HTMLElement;
          if ((e.key === "Enter" || e.key === " ") && onImage && img instanceof HTMLImageElement && img.getAttribute("role") === "button") {
            e.preventDefault();
            onImage(img.currentSrc || img.src, img.alt);
          }
        }}
        onClick={(e) => {
          // An embed's card plays its player in its place; a card without one opens as a link.
          const card = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.embed[data-player]");
          if (card && playEmbed(card)) {
            e.preventDefault();
            return;
          }
          // A picture (not an icon, not an embed's thumbnail) opens full screen, also inside a link.
          const img = (e.target as HTMLElement).closest<HTMLImageElement>("img:not(.small)");
          if (img && onImage && !img.closest("a.embed")) {
            e.preventDefault();
            onImage(img.currentSrc || img.src, img.alt);
            return;
          }
          const id = (e.target as HTMLElement).closest<HTMLElement>("mark[data-highlight]")?.dataset.highlight;
          if (id && document.getSelection()?.isCollapsed !== false) onOpen(id);
        }}
      />
    </>
  );
}

function Status({ anchor }: { anchor: Anchor | undefined }) {
  if (anchor?.kind === "approximate") return <p className="text-xs text-muted-foreground">{t("highlightApproximate")}</p>;
  if (anchor?.kind === "notFound") return <p className="text-xs text-muted-foreground">{t("highlightNotFound")}</p>;
  return null;
}

/** Not a blockquote: in a button, a screen reader would leave its words out of the name. */
function Quote({ text, lines }: { text: string; lines: number }) {
  return (
    <div dir="auto" className="border-s-[3px] border-primary ps-3 text-start text-sm wrap-anywhere italic" style={{ display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
      {text}
    </div>
  );
}

/** One highlight: its passage, how it was found, its note to edit, and Remove (not for a new one). */
export function HighlightDialog({
  highlight,
  anchor,
  onSave,
  onRemove,
  onClose,
}: {
  highlight: Highlight;
  anchor: Anchor | undefined;
  /** `before` is the note the dialog opened with: the highlight's own may have changed on another device since. */
  onSave: (note: string, before: string) => void;
  onRemove: (() => void) | null;
  onClose: () => void;
}) {
  const [before] = useState(highlight.note);
  const [note, setNote] = useState(before);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("highlightTitle")}
      closeLabel={t("close")}
      cancel={t("cancel")}
      footer={
        <>
          {onRemove ? (
            <Button
              variant="destructive"
              title={t("highlightRemove")}
              // At the other end, away from Cancel and Save.
              className="order-first mr-auto"
              onClick={() => {
                onRemove();
                onClose();
              }}
            >
              <Trash2 />
              <span className="sr-only">{t("highlightRemove")}</span>
            </Button>
          ) : null}
          <Button
            onClick={() => {
              onSave(note, before);
              onClose();
            }}
          >
            {t("save")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Quote text={highlight.quote} lines={8} />
        <Status anchor={anchor} />
        <label className="block space-y-2 text-sm">
          <span className="block font-medium">{t("note")}</span>
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="w-full resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
    </Dialog>
  );
}

/** Every highlight of the article, in the order they were made; click one to see or change it. */
export function HighlightsDialog({
  highlights,
  anchors,
  notCopied,
  onOpen,
  onClose,
}: {
  highlights: Highlight[];
  anchors: Map<string, Anchor>;
  /** The ones Instapaper refused (#164): "Not in Instapaper", tried again a day later. */
  notCopied?: string[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${t("highlightsTitle")} · ${highlights.length}`} closeLabel={t("close")}>
      {highlights.length === 0 ? <p className="text-sm text-muted-foreground">{t("highlightsNone")}</p> : null}
      <ul className="space-y-1">
        {[...highlights]
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => onOpen(h.id)} className="w-full cursor-pointer space-y-1 rounded-lg p-2 text-left hover:bg-muted">
                <Quote text={h.quote} lines={4} />
                {h.note ? <p className="pl-[15px] text-xs wrap-anywhere text-muted-foreground">{h.note}</p> : null}
                <div className="pl-[15px]">
                  <Status anchor={anchors.get(h.id)} />
                </div>
                {notCopied?.includes(h.id) ? <p className="pl-[15px] text-xs font-medium text-muted-foreground">{t("highlightNotInInstapaper")}</p> : null}
              </button>
            </li>
          ))}
      </ul>
    </Dialog>
  );
}
