import { useState } from "react";
import { app, useApp } from "@/lib/app";
import { syncProblemText } from "@/lib/instapaperText";
import { t } from "@/lib/i18n";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { BookmarkCheck, MailOpen } from "lucide-react";
import { Group, GroupBody, GroupRow } from "./ui/group";
import { SwitchRow } from "./ui/switch";

const NAME = "Instapaper";

/**
 * Instapaper in Manage › Saved (#145, #251), as on Android: connect or disconnect it, and how it is
 * doing. Everything in Saved syncs both ways, highlights included: there is nothing to choose.
 */
export function InstapaperSettings() {
  const { instapaper, instapaperBusy, instapaperProblem, instapaperImportChoice, settings, syncStatus, account } = useApp();
  // Nothing goes to Instapaper while the account can't be synced (App.sync).
  const waits = app.accountFailed(syncStatus);
  // Instapaper is a connected service, separate from the Content account (#166).
  if (!instapaper) {
    return (
      <div className="space-y-2">
        <Group>
          <GroupRow icon={BookmarkCheck} title={NAME}>
            <Button variant="outline" onClick={() => app.connectInstapaper()}>
              {t("instapaperSignIn")}
            </Button>
          </GroupRow>
        </Group>
        {instapaperProblem === "auth" ? <p className="px-1 text-sm text-destructive" role="alert">{syncProblemText("auth")}</p> : null}
        {/* What connecting does, as footer text under the group. */}
        <p className="px-1 text-xs text-muted-foreground">{t("instapaperBody")}</p>
      </div>
    );
  }
  // Just connected, and the question closed without an answer (#251): answer it here.
  if (instapaperImportChoice) {
    return (
      <Group label={NAME}>
        <GroupBody>
          <p className="text-sm text-muted-foreground">{t("instapaperImportBody")}</p>
          <div className="flex flex-wrap gap-2">
          <Button onClick={() => app.chooseInstapaperImport(true)}>{t("serviceImportTitle")}</Button>
          <Button variant="outline" onClick={() => app.chooseInstapaperImport(false)}>
            {t("instapaperImportSkip")}
          </Button>
          <Button variant="ghost" onClick={() => void app.disconnectInstapaper()}>
            {t("instapaperSignOut")}
          </Button>
          </div>
        </GroupBody>
      </Group>
    );
  }
  // Signed in again since: that one is over.
  const problem = instapaperProblem && instapaperProblem !== "auth" ? <span className="text-destructive">{syncProblemText(instapaperProblem)}</span> : null;
  return (
    <div className="space-y-2">
    <Group>
      <GroupRow icon={BookmarkCheck} title={NAME} summary={instapaperBusy ? t("syncing") : waits ? t("instapaperWaits") : (problem ?? t("instapaperSyncsEverything"))}>
        <Button variant="outline" onClick={() => void app.disconnectInstapaper()}>
          {t("instapaperSignOut")}
        </Button>
      </GroupRow>
      <NewsletterUnreadSwitch checked={settings.newsletterUnread} />
    </Group>
      {/* The sign-in travels with the account. */}
      {account ? <p className="px-1 text-xs text-muted-foreground">{t("instapaperSignOutBody")}</p> : null}
    </div>
  );
}

/**
 * Mark incoming newsletters as unread (newsletters.ts): here and on + › Subscribe to newsletter's
 * Instapaper page. On, a newsletter that comes in is bold with a dot until read, and a dot on Saved
 * and the Newsletters chip says one waits; off, they come in read (turning it off reads them).
 */
export function NewsletterUnreadSwitch({ checked }: { checked: boolean }) {
  return <SwitchRow icon={MailOpen} title={t("newsletterUnread")} summary={t("newsletterUnreadSummary")} checked={checked} onChange={(v) => app.setNewsletterUnread(v)} />;
}

/** Asked once, right after connecting Instapaper (#251): bring in everything it has now, or not. */
export function InstapaperImportDialog() {
  const { instapaperImportChoice } = useApp();
  // Closed without an answer: Manage › Saved still asks.
  const [dismissed, setDismissed] = useState(false);
  return (
    <Dialog
      open={instapaperImportChoice && !dismissed}
      onOpenChange={(o) => !o && setDismissed(true)}
      title={t("instapaperImportTitle")}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="ghost" onClick={() => app.chooseInstapaperImport(false)}>
            {t("instapaperImportSkip")}
          </Button>
          <Button onClick={() => app.chooseInstapaperImport(true)}>{t("serviceImportTitle")}</Button>
        </>
      }
    >
      <p className="text-sm">{t("instapaperImportBody")}</p>
    </Dialog>
  );
}
