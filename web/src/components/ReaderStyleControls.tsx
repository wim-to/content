import { ALargeSmall, Minus, Moon, PaintBucket, Plus, Rows3, Type } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { app, useApp } from "@/lib/app";
import { t } from "@/lib/i18n";
import { MAX_TEXT_SIZE, MIN_TEXT_SIZE, withTextSize, type ReaderBackground, type ReaderFont, type ReaderSpacing, type ReaderStyle } from "@/lib/readerStyle";
import { pageClass, textStyle, useAppDark } from "./readerPage";
import { Button } from "./ui/button";
import { cn } from "./ui/cn";
import { Segmented } from "./ui/segmented";
import { GroupRow } from "./ui/group";
import { SwitchRow } from "./ui/switch";

/**
 * Font, text size, spacing, background and Auto dark, like the Android app's text settings. Its rows
 * are a group's rows (it sits in a `Group`), each with its icon; `preview` adds a sample paragraph.
 */
export function ReaderStyleControls({ preview }: { preview?: boolean }) {
  const { settings } = useApp();
  const style = settings.readerStyle;
  const appDark = useAppDark(settings.theme);
  const change = (readerStyle: ReaderStyle) => app.updateSettings({ readerStyle });
  return (
    <div className="divide-y">
      {preview ? (
        <div className="p-4">
          <p className={cn("rounded-lg border bg-card p-4 text-foreground", pageClass(style, appDark))} style={textStyle(style)}>
            {t("readerPreview")}
          </p>
        </div>
      ) : null}
      <Row icon={Type} label={t("font")}>
        <Segmented<ReaderFont>
          label={t("font")}
          value={style.font}
          onChange={(font) => change({ ...style, font })}
          options={[
            { value: "sans", label: t("fontSans") },
            { value: "serif", label: t("fontSerif") },
          ]}
        />
      </Row>
      <Row icon={ALargeSmall} label={t("textSize")}>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" onClick={() => change(withTextSize(style, style.textSize - 1))} disabled={style.textSize <= MIN_TEXT_SIZE} aria-label={t("smaller")} title={t("smaller")}>
            <Minus />
          </Button>
          <span className="min-w-6 text-center text-sm tabular-nums" aria-live="polite">
            {style.textSize}
          </span>
          <Button variant="outline" size="icon" onClick={() => change(withTextSize(style, style.textSize + 1))} disabled={style.textSize >= MAX_TEXT_SIZE} aria-label={t("larger")} title={t("larger")}>
            <Plus />
          </Button>
        </div>
      </Row>
      <Row icon={Rows3} label={t("spacing")}>
        <Segmented<ReaderSpacing>
          label={t("spacing")}
          value={style.spacing}
          onChange={(spacing) => change({ ...style, spacing })}
          options={[
            { value: "compact", label: t("spacingCompact") },
            { value: "normal", label: t("spacingNormal") },
            { value: "relaxed", label: t("spacingRelaxed") },
          ]}
        />
      </Row>
      <Row icon={PaintBucket} label={t("background")}>
        <Segmented<ReaderBackground>
          label={t("background")}
          value={style.background}
          onChange={(background) => change({ ...style, background })}
          options={[
            { value: "default", label: t("backgroundDefault") },
            { value: "sepia", label: t("backgroundSepia") },
            { value: "dark", label: t("backgroundDark") },
          ]}
        />
      </Row>
      <SwitchRow icon={Moon} title={t("autoDark")} summary={t("autoDarkSummary")} checked={style.autoDark} onChange={(autoDark) => change({ ...style, autoDark })} />
    </div>
  );
}

function Row({ label, children, icon }: { label: string; children: React.ReactNode; icon: LucideIcon }) {
  return (
    <GroupRow icon={icon} title={label}>
      {children}
    </GroupRow>
  );
}
