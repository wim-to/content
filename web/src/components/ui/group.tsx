import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * Rows that belong together, in one bordered card on the page's tone, a line between them
 * (shadcn/ui's item group). Settings, the account and the forms' choices use it, so a page reads as a
 * few groups rather than loose rows.
 */
export function Group({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      {label ? <h3 className="px-1 text-sm font-semibold">{label}</h3> : null}
      <div className="divide-y overflow-hidden rounded-lg border bg-card">{children}</div>
    </section>
  );
}

const rowBox = "flex w-full items-center gap-4 px-4 py-3 text-left";

function RowText({ icon: Icon, title, summary }: { icon?: LucideIcon; title: string; summary?: ReactNode }) {
  return (
    <>
      {Icon ? <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
      {/* A width of its own, so a wide control moves under the text and never squeezes it. */}
      <span className="min-w-[min(8rem,100%)] flex-1 wrap-anywhere hyphens-auto">
        <span className="block text-sm font-medium">{title}</span>
        {summary ? <span className="block text-sm text-muted-foreground">{summary}</span> : null}
      </span>
    </>
  );
}

/** A row that leads to a page: icon, title, what it holds, chevron. */
export function GroupLink({ icon, title, summary, onClick, autoFocus }: { icon?: LucideIcon; title: string; summary?: string; onClick: () => void; autoFocus?: boolean }) {
  return (
    <button type="button" autoFocus={autoFocus} onClick={onClick} className={cn(rowBox, "flex-wrap cursor-pointer transition-colors hover:bg-accent focus-visible:-outline-offset-2")}>
      <RowText icon={icon} title={title} summary={summary ? <span className="block truncate">{summary}</span> : undefined} />
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

/** A row that holds a control (a segmented choice, buttons) or only says something. */
export function GroupRow({ icon, title, summary, children, stacked = false }: { icon?: LucideIcon; title: string; summary?: ReactNode; children?: ReactNode; stacked?: boolean }) {
  return (
    <div className={cn(rowBox, "flex-wrap")}>
      <RowText icon={icon} title={title} summary={summary} />
      {children ? <div className={cn("flex max-w-full shrink-0 flex-wrap items-center gap-2", stacked && "w-full")}>{children}</div> : null}
    </div>
  );
}

/** Anything else inside a group (a form, a preview), with the rows' padding. */
export function GroupBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("space-y-3 px-4 py-4", className)}>{children}</div>;
}
