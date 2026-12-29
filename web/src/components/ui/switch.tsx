import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

/** An on/off setting: the whole row is the switch. Sits in a `Group` (ui/group.tsx), with the setting's icon before it. */
export function SwitchRow({ icon: Icon, title, summary, checked, onChange, disabled = false }: { icon?: LucideIcon; title: string; summary?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full flex-wrap cursor-pointer items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
    >
      {Icon ? <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
      {/* As in ui/group.tsx: with very large text the switch moves under the text. */}
      <span className="min-w-[min(7rem,100%)] flex-1 wrap-break-word hyphens-auto">
        <span className="block text-sm font-medium">{title}</span>
        {summary ? <span className="block text-sm text-muted-foreground">{summary}</span> : null}
      </span>
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full outline-offset-0 transition-colors forced-colors:outline", checked ? "bg-primary forced-colors:bg-[Highlight]" : "bg-input")}>
        <span className={cn("absolute top-1 size-4 rounded-full bg-white shadow transition-all forced-colors:bg-[ButtonText]", checked ? "left-6" : "left-1")} />
      </span>
    </button>
  );
}
