import { app, useApp } from "@/lib/app";
import { t } from "@/lib/i18n";
import { feedTabOf, unreadKeys } from "@/lib/library";
import { sameTab, savedStates, toReadHere } from "@/lib/saved";
import { tabCount } from "@/lib/tabCount";
import { Badge } from "./ui/badge";
import { cn } from "./ui/cn";
import { radioKeys } from "./ui/focus";
import { useListedLibrary } from "./useListed";

/**
 * Which view of the place: Unread / All in Feeds, To read / All in Saved: the same articles
 * narrowed. Drawn as shadcn/ui's tabs list (the chosen one raised), the web's own look. Above the
 * list on a phone-sized window, in the sidebar on a wide one. The first view (Unread, To read) has
 * how many are in it in a badge after its name ([count]).
 */
export function ViewSwitch({ labels, count, selected, onSelect, onPick, className }: { labels: string[]; count: number; selected: number; onSelect: (index: number) => void; /** Any view was clicked, also the one shown. */ onPick?: () => void; className?: string }) {
  return (
    <div role="radiogroup" onKeyDown={radioKeys} aria-label={t("view")} className={cn("flex h-9 items-center rounded-lg pointer-coarse:h-auto bg-muted p-[3px] text-muted-foreground", className)}>
      {labels.map((label, i) => {
        const on = i === selected;
        const number = i === 0 ? tabCount(count) : null;
        return (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={number ? `${label} ${number}` : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => {
              if (!on) onSelect(i);
              onPick?.();
            }}
            className={cn(
              "flex h-full min-w-0 flex-auto cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium transition-colors",
              on ? "bg-card text-foreground shadow-sm" : "hover:text-foreground",
            )}
          >
            <span className="truncate">{label}</span>
            {number ? <Badge>{number}</Badge> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Feeds' switch: Unread or All. */
export function FeedViewSwitch({ onPick, className }: { onPick?: () => void; className?: string }) {
  const { settings, selection } = useApp();
  // Without the articles the hidden words leave out, for the topic, feed or sender picked.
  const unread = unreadKeys(useListedLibrary(), selection).size;
  const tab = feedTabOf(settings.unreadOnly);
  return <ViewSwitch labels={[t("unread"), t("all")]} count={unread} selected={tab === "unread" ? 0 : 1} onSelect={(i) => app.setUnreadOnly(i === 0)} onPick={onPick} className={className} />;
}

/** Saved's switch: To read or All; a topic or Liked stays chosen. */
export function SavedViewSwitch({ onPick, className }: { onPick?: () => void; className?: string }) {
  const { savedFilter: filter, library } = useApp();
  const selected = Math.max(0, savedStates.findIndex((s) => sameTab(s, filter.tab)));
  return <ViewSwitch labels={[t("toRead"), t("all")]} count={toReadHere(library, filter)} selected={selected} onSelect={(i) => app.showSaved({ ...filter, tab: savedStates[i] })} onPick={onPick} className={className} />;
}
