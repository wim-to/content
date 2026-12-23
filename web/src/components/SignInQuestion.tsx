import { CircleAlert } from "lucide-react";
import { app, useApp } from "@/lib/app";
import { t } from "@/lib/i18n";
import { Empty } from "./ArticleList";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

/** Asks before a sign-in link nobody asked for here signs in, or one replaces this browser's library with that account's. */
export function SignInQuestionDialog() {
  const { signInQuestion: question } = useApp();
  if (!question) return null;
  const { replaces, empty } = question;
  const body =
    replaces === null ? t(empty ? "signInEmpty" : "signInAdds") : replaces ? t("signInReplaces").replace("{account}", () => replaces) : t("signInReplacesOther");
  return (
    <Dialog
      popup
      open
      onOpenChange={(open) => !open && app.confirmSignIn(false)}
      title={t("signInTitle").replace("{email}", () => question.email)}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="outline" onClick={() => app.confirmSignIn(false)}>
            {t("cancel")}
          </Button>
          <Button onClick={() => app.confirmSignIn(true)}>{t("newsletterOwnSignIn")}</Button>
        </>
      }
    >
      <p className="text-sm">{body}</p>
    </Dialog>
  );
}

/** What this browser stored couldn't be read: shown instead of an empty library, which would sync as if everything had been removed. */
export function Unreadable() {
  return (
    <main className="flex h-full items-center justify-center">
      <Empty icon={CircleAlert} title={t("unreadableTitle")} text={t("unreadableBody")}>
        <Button onClick={() => location.reload()}>{t("retry")}</Button>
      </Empty>
    </main>
  );
}
