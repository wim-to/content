import { app, useApp } from "@/lib/app";
import { t } from "@/lib/i18n";
import { feedTabOf } from "@/lib/library";
import { sameTab, savedStates } from "@/lib/saved";
import { cn } from "./ui/cn";
import { radioKeys } from "./ui/focus";

/**
 * Which view of the place: Unread / All in Feeds, To read / All in Saved: the same articles
 * narrowed. Drawn as shadcn/ui's tabs list (the chosen one raised), the web's own look. Above the
 * list on a phone-sized window, in the sidebar on a wide one.
 */
export function ViewSwitch({ labels, selected, onSelect, onPick, className }: { labels: string[]; selected: number; onSelect: (index: number) => void; /** Any view was clicked, also the one shown. */ onPick?: () => void; className?: string }) {
  return (
    <div role="radiogroup" onKeyDown={radioKeys} aria-label={t("view")} className={cn("flex h-9 items-center rounded-lg pointer-coarse:h-auto bg-muted p-[3px] text-muted-foreground", className)}>
      {labels.map((label, i) => {
        const on = i === selected;
        return (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => {
              if (!on) onSelect(i);
              onPick?.();
            }}
            className={cn(
              "flex h-full min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium transition-colors",
              on ? "bg-card text-foreground shadow-sm" : "hover:text-foreground",
            )}
          >
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Feeds' switch: Unread or All. */
export function FeedViewSwitch({ onPick, className }: { onPick?: () => void; className?: string }) {
  const { settings } = useApp();
  const tab = feedTabOf(settings.unreadOnly);
  return <ViewSwitch labels={[t("unread"), t("all")]} selected={tab === "unread" ? 0 : 1} onSelect={(i) => app.setUnreadOnly(i === 0)} onPick={onPick} className={className} />;
}

/** Saved's switch: To read or All; a topic or Liked stays chosen. */
export function SavedViewSwitch({ onPick, className }: { onPick?: () => void; className?: string }) {
  const { savedFilter: filter } = useApp();
  const selected = Math.max(0, savedStates.findIndex((s) => sameTab(s, filter.tab)));
  return <ViewSwitch labels={[t("toRead"), t("all")]} selected={selected} onSelect={(i) => app.showSaved({ ...filter, tab: savedStates[i] })} onPick={onPick} className={className} />;
}
