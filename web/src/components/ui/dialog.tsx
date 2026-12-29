import * as D from "@radix-ui/react-dialog";
import { ArrowLeft, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import { Button } from "./button";
import { cn } from "./cn";
import { giveFocusBack } from "./focus";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel: string;
  wide?: boolean;
  /** A form: Cancel as an outline button before the footer's main button (shadcn/ui's dialog footer). */
  cancel?: string;
  /** A dialog whose changes are kept at once (Manage feeds, Manage topics): Done at the bottom right. */
  done?: string;
  /** The back arrow's label, when this dialog opens as a page of another. */
  backLabel?: string;
  /** Set while this dialog shows a page of its own (Settings): Escape goes back with it instead of closing. */
  onBack?: () => void;
  /** A button at the right end of the title row: Remove's trash can, away from Cancel and Save. */
  headerAction?: ReactNode;
  /**
   * A confirmation (Remove …?): a small dialog over the one it is asked from, never a page of it, so
   * it reads as a question, as on Android.
   */
  popup?: boolean;
};

/** A page open in a dialog: what Back does (the same as closing it). */
type Page = { id: string; back: () => void };

type Host = { slot: HTMLDivElement | null; top: string | null; add: (page: Page) => void; remove: (id: string) => void };

const PageHost = createContext<Host | null>(null);

/**
 * A dialog, the way every one in the app opens (one dialog, never one over another). Opened
 * from within another dialog (Edit topics in Add feed, a feed in Manage feeds, Manage feeds in
 * Settings), it doesn't open a second one: it becomes a page of that dialog, with a back arrow before
 * its title. Back (the arrow or Escape) shows the dialog under it as it
 * was: its state stays where it was declared.
 */
export function Dialog(props: Props) {
  const host = useContext(PageHost);
  return host && !props.popup ? <DialogPage host={host} {...props} /> : <RootDialog {...props} />;
}

function RootDialog({ open, onOpenChange, title, description, children, footer, closeLabel, wide, cancel, done, onBack, headerAction, popup }: Props) {
  const [pages, setPages] = useState<Page[]>([]);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const top = pages.at(-1) ?? null;
  // Stable, so a page's effect runs only when it opens or closes.
  const add = useCallback((page: Page) => setPages((list) => [...list.filter((p) => p.id !== page.id), page]), []);
  const remove = useCallback((id: string) => setPages((list) => list.filter((p) => p.id !== id)), []);
  const host: Host = { slot, top: top?.id ?? null, add, remove };
  const content = useRef<HTMLDivElement>(null);
  // The field being typed in, once something was changed in it.
  const typing = useRef<Element | null>(null);
  // Whether a field here had the focus when the mouse went down: by the time Radix says so, the browser has moved it.
  const wasTypingIn = useRef<HTMLElement | null>(null);
  // Whether it went down on App's message: its button can have taken the message away before Radix asks.
  const onMessage = useRef(false);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      onMessage.current = e.target instanceof Element && !!e.target.closest("[data-toast]");
      const active = document.activeElement;
      wasTypingIn.current = active instanceof HTMLElement && active.matches("input, textarea, [contenteditable]") && content.current?.contains(active) ? active : null;
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  // A page that closed took the focus with it: back to what opened it.
  const hadPages = useRef(0);
  useEffect(() => {
    if (pages.length < hadPages.current && (!document.activeElement || document.activeElement === document.body || document.activeElement === content.current)) giveFocusBack(null);
    hadPages.current = pages.length;
  }, [pages.length]);
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        {/* A confirmation dims the dialog it is asked from too. */}
        <D.Overlay className={cn("fixed inset-0 bg-black/40 backdrop-blur-[1px]", popup ? "z-50" : "z-40")} />
        <D.Content
          ref={content}
          className={cn(
            "fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border bg-background shadow-xl focus:outline-none",
            wide ? "max-w-2xl" : "max-w-md",
          )}
          // While typing in it, a click beside the dialog only ends the typing, as on Android (where it
          // closes the keyboard first): what was typed isn't lost by a stray click. A second click closes it.
          onPointerDownOutside={(e) => {
            if (!wasTypingIn.current) return;
            e.preventDefault();
            wasTypingIn.current.blur();
          }}
          // A message (App's toast) and its Undo lie over the dialog: using them leaves it open.
          onInteractOutside={(e) => {
            const byFocus = e.detail.originalEvent.type === "focusin";
            if (byFocus ? e.target instanceof Element && e.target.closest("[data-toast]") : onMessage.current) e.preventDefault();
          }}
          // Opened from another dialog, that one took the focus from the field before it was gone: Radix
          // would then start at the first button, Close.
          onOpenAutoFocus={(e) => {
            const field = content.current?.querySelector<HTMLElement>("[data-autofocus]");
            if (!field) return;
            e.preventDefault();
            field.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            giveFocusBack(content.current);
          }}
          onInput={(e) => (typing.current = e.target as Element)}
          onBlur={() => (typing.current = null)}
          // Escape on a page goes back to the dialog under it; on the dialog itself it closes. In a field
          // just typed in, it only ends the typing first, like a click beside the dialog.
          onEscapeKeyDown={(e) => {
            const field = typing.current;
            if (field instanceof HTMLElement && field === document.activeElement && field.matches("input, textarea, [contenteditable]")) {
              e.preventDefault();
              field.blur();
              return;
            }
            const back = top?.back ?? onBack;
            if (!back) return;
            e.preventDefault();
            back();
          }}
        >
          <PageHost.Provider value={host}>
            <div className={cn("flex min-h-0 flex-1 flex-col", top && "hidden")}>
              <div className="flex items-start gap-2 px-4 sm:px-6 pt-5 pb-3">
                <div className="min-w-0 flex-1 pointer-coarse:pt-2">
                  <D.Title className="text-xl font-bold tracking-tight wrap-break-word">{title}</D.Title>
                  {description ? <D.Description className="mt-1 text-sm wrap-anywhere text-muted-foreground">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
                </div>
                {headerAction ? <div className="-mt-1 -mr-2 shrink-0">{headerAction}</div> : null}
                <D.Close className="-mr-2 cursor-pointer rounded-md p-2 opacity-70 transition-opacity hover:opacity-100" aria-label={closeLabel}>
                  <X className="size-4" />
                </D.Close>
              </div>
              {/* pt-1: the first field's focus ring isn't cut off by the scrolling body. */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-4">{children}</div>
              {/* shadcn/ui's dialog footer: everything at the right, Cancel (outline) before the main
                  button; Done (changes are kept at once) is the main button. */}
              {footer || cancel || done ? (
                <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-6 pt-2 pb-5">
                  {cancel ? (
                    <D.Close asChild>
                      <Button variant="outline">{cancel}</Button>
                    </D.Close>
                  ) : null}
                  {footer}
                  {done ? (
                    <D.Close asChild>
                      <Button>{done}</Button>
                    </D.Close>
                  ) : null}
                </div>
              ) : null}
            </div>
            {/* The pages opened from within it: only the last one shows. */}
            <div ref={setSlot} className="contents" />
          </PageHost.Provider>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function DialogPage({ host, open, onOpenChange, title, description, children, footer, backLabel, headerAction }: Props & { host: Host }) {
  const id = useId();
  const back = useRef(() => onOpenChange(false));
  useLayoutEffect(() => {
    back.current = () => onOpenChange(false);
  });
  const { add, remove } = host;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    add({ id, back: () => back.current() });
    return () => remove(id);
  }, [open, id, add, remove]);
  const shown = open && host.top === id;
  // A page coming into view takes the focus (its first field, or the back arrow); one that comes back, where it was.
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!shown) return;
    const was = focused.current;
    if (was?.isConnected && box.current?.contains(was)) return was.focus({ preventScroll: true });
    const first = box.current?.querySelector<HTMLElement>("input, textarea, select") ?? box.current?.querySelector<HTMLElement>("button");
    // From its top: the first field can be far down the page.
    first?.focus({ preventScroll: true });
  }, [shown]);
  if (!open || !host.slot) return null;
  return createPortal(
    <div ref={box} onFocus={(e) => void (box.current?.contains(e.target) && (focused.current = e.target))} className={cn("flex min-h-0 flex-1 flex-col", !shown && "hidden")} role="group" aria-label={title}>
      <div className="flex items-start gap-1 py-3 pr-6 pl-3">
        <button type="button" onClick={() => back.current()} className="mt-0.5 shrink-0 cursor-pointer rounded-md p-2 hover:bg-accent" aria-label={backLabel ?? t("back")}>
          <ArrowLeft className="size-4" />
        </button>
        <div className="min-w-0 flex-1 pt-0.5 pointer-coarse:pt-2.5">
          <h2 className="text-xl font-bold tracking-tight wrap-break-word">{title}</h2>
          {description ? <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{description}</p> : null}
        </div>
        {headerAction ? <div className="-mr-2 shrink-0">{headerAction}</div> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-4">{children}</div>
      {footer ? <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-6 pt-2 pb-5">{footer}</div> : null}
    </div>,
    host.slot,
  );
}
