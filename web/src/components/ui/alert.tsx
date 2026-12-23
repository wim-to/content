import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";

type Tone = "info" | "warning" | "error";

const tones: Record<Tone, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: "border-border bg-card", icon: "text-muted-foreground", Icon: Info },
  warning: { box: "border-warning/50 bg-warning/10", icon: "text-warning", Icon: TriangleAlert },
  error: { box: "border-destructive/50 bg-destructive/5", icon: "text-destructive", Icon: CircleAlert },
};

/**
 * Something the reader should know about what is on screen (shadcn/ui's alert): an icon, the
 * sentence, and at most one action at the end. `error` is announced at once, the others politely.
 */
export function Alert({ tone = "info", children, action, className }: { tone?: Tone; children: ReactNode; action?: ReactNode; className?: string }) {
  const { box, icon, Icon } = tones[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm", box, className)}>
      <Icon className={cn("size-4 shrink-0", icon)} aria-hidden="true" />
      <div className="min-w-0 grow basis-48 wrap-anywhere">{children}</div>
      {action}
    </div>
  );
}
