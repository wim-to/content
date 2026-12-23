import { t } from "./i18n";

/** What Settings says about a sync with Instapaper that failed, by the problem's name (serviceSync.ts), as on Android. */
export function syncProblemText(problem: string): string {
  switch (problem) {
    case "auth":
      return t("instapaperAuth");
    case "limit":
      return t("instapaperLimit");
    case "rateLimit":
      return t("instapaperLater");
    case "account":
      return t("instapaperWaits");
    case "offline":
      return t("errorOffline");
    default:
      return t("errorServer");
  }
}
