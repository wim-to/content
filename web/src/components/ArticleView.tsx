import { ALargeSmall, ArrowLeft, Circle, CircleCheck, EllipsisVertical, ExternalLink, FileText, Flag, MailMinus, Plus, Quote, Tag, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { forgetPlace, keepPlace, positionOf, progressToStore, scrollFor, takePlace } from "@/lib/readingProgress";
import { app, useApp } from "@/lib/app";
import { useShare } from "./useShare";
import { MAX_REPORT_COMMENT, REPORT_PROBLEMS, report, textOf, type ReportProblem } from "@/lib/articleReport";
import { needsFullText, wantsFullText } from "@/lib/fullArticle";
import { cachedNow, keep } from "@/lib/fullArticleStore";
import { formatDateTime, plural, t, type Key } from "@/lib/i18n";
import { itemForArticle, type Highlight } from "@/lib/items";
import { articleKey, sortTime, type Article } from "@/lib/library";
import { feedArticleOf, hostOf, isItemArticle, siteOf, sourceOf } from "@/lib/saved";
import { extensionPresent } from "@/lib/extension";
import { FetchError } from "@/lib/proxy";
import { resolveText } from "@/lib/sharedText";
import { sanitizeArticle, showsPicture } from "@/lib/sanitize";
import { FeedIcon } from "./FeedIcon";
import { HighlightDialog, HighlightedText, HighlightsDialog } from "./Highlights";
import { useAnchors } from "./useAnchors";
import { LibraryBar, NARROW_ONLY, RemoveDialog } from "./SavedActions";
import { chip } from "./TopicChips";
import { readerMenu } from "@/lib/readerMenu";
import { pageClass, textStyle, useAppDark } from "./readerPage";
import { ReaderStyleControls } from "./ReaderStyleControls";
import { Button } from "./ui/button";
import { cn } from "./ui/cn";
import { Alert } from "./ui/alert";
import { Dialog } from "./ui/dialog";
import { Group } from "./ui/group";
import { giveFocusBack, menuEntries, menuKeys } from "./ui/focus";
import { useEscape } from "./ui/useEscape";
import { kindOf } from "@/lib/feedKinds";
import { instapaperBookmarkId } from "@/lib/instapaperLinks";
import { hasEnvelopeBadge, isNewsletterEmail } from "@/lib/newsletterAddresses";
import { senderOfArticle, shownSender } from "@/lib/newsletterSenders";
import { canUnsubscribe } from "@/lib/unsubscribe";
import { useSenderRules } from "./useListed";
import { ImageViewer } from "./ImageViewer";

/** The full article for one address: loaded, or failed and why (no answer yet means it is loading). */
type Full = { link: string; html: string | null; blocked?: boolean };

/** The parent gives each article its own key, so this state starts fresh for every article. */
/** Kept the same between renders, so the page isn't drawn again for nothing. */
const NO_HIGHLIGHTS: Highlight[] = [];

/** How long an article that opens where it was left keeps to that place while its pictures load. */
const SETTLE_MS = 3000;
/** What a reader moves through an article with. */
const MOVES = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

export function ArticleView({
  article,
  onBack,
  onMessage,
}: {
  article: Article;
  onBack: () => void;
  onMessage: (text: string, action?: { label: string; run: () => void }) => void;
}) {
  const { library, settings, instapaperNotCopied } = useApp();
  const rules = useSenderRules();
  // A saved article (also a feed article that was saved): the feed it came from (or its website)
  // above it, and Saved's actions instead of read state and Save.
  const fromSaved = isItemArticle(article);
  const found = fromSaved ? library.items.find((i) => i.key === article.id) : itemForArticle(library, article);
  const saved = found?.readingList ? found : null;
  const site = hostOf(article.link);
  const feed = fromSaved ? (saved ? sourceOf(saved, library) : site ? siteOf(site) : undefined) : library.feeds.find((f) => f.url === article.feedUrl);
  // A newsletter shows who sent it, with their website's icon, in the feed's place.
  const sender = shownSender(rules, feed, article);
  const current = library.articles.find((a) => articleKey(a) === articleKey(article)) ?? article;
  const link = article.link;
  // A newsletter feed's article is the whole newsletter: never the website's text.
  const newsletter = !!feed && kindOf(feed) === "newsletter";
  // A saved one whose email is gone here has its text in the account (app.keepNewsletterTexts).
  const newsletterText = newsletter && (!saved || !!feedArticleOf(saved, library));
  const canLoad = !!link && !newsletterText;
  const [longText] = useState(() => !needsFullText(article.html, link));
  const [useFull, setUseFull] = useState(() => canLoad && wantsFullText(settings.fullArticles, !fromSaved, !longText, !!saved));
  const [full, setFull] = useState<Full | null>(() => {
    const known = link ? cachedNow(link) : null;
    return link && known ? { link, html: known } : null;
  });
  const [textOpen, setTextOpen] = useState(false);
  const [viewing, setViewing] = useState<{ src: string; alt: string } | null>(null);
  const appDark = useAppDark(settings.theme);
  const style = settings.readerStyle;

  const loaded = full && full.link === link ? full : null;
  // A saved article shows the one text every device shows, stored in the account (sharedText.ts).
  const savedKey = saved?.key ?? null;
  useEffect(() => {
    if (!useFull || !link || loaded) return;
    let cancelled = false;
    (async () => {
      const html = await resolveText(
        savedKey !== null,
        () => (savedKey ? app.storedText(savedKey) : Promise.resolve(null)),
        () => app.articleText(link),
        (own) => (savedKey ? app.storeText(savedKey, own) : Promise.resolve(null)),
      );
      if (html) void keep(link, html);
      if (!cancelled) setFull({ link, html });
    })().catch((e) => !cancelled && setFull({ link, html: null, blocked: e instanceof FetchError && e.kind === "blocked" && !extensionPresent() }));
    return () => {
      cancelled = true;
    };
  }, [useFull, link, loaded, savedKey]);
  const keptHtml = newsletterText ? article.html : null;
  useEffect(() => {
    if (savedKey && link && keptHtml) void app.keepNewsletterTexts([{ key: savedKey, url: link, html: keptHtml }]);
  }, [savedKey, link, keptHtml]);
  // With the extension: the whole article, loaded with the user's sign-ins, replaces a preview (#467, #468).
  // On its own: showing the first text ends the effect above.
  const textShown = loaded !== null;
  useEffect(() => {
    if (!useFull || !link || !savedKey || !textShown) return;
    let cancelled = false;
    void app.upgradeWithSignIns(savedKey, link).then((better) => {
      if (!better) return;
      void keep(link, better);
      if (!cancelled) setFull({ link, html: better });
    });
    return () => {
      cancelled = true;
    };
  }, [useFull, link, savedKey, textShown]);
  const fullHtml = useFull ? loaded?.html : undefined;

  const siteUrl = feed?.siteUrl ?? null;
  const base = article.link ?? siteUrl ?? article.feedUrl;
  const feedHtml = article.html;
  const showImages = settings.showImages;
  const html = useSanitized(fullHtml ?? feedHtml, base, showImages, newsletter || isNewsletterEmail(link));
  const showHero = settings.showImages && article.imageUrl && !showsPicture(html, article.imageUrl);

  // Share (#246): Send with Content and the people shared with before, then Other apps.
  const [share, shareDialog] = useShare((text) => onMessage(text));

  // The dialog to file it (folder and tags) says it was saved.
  // One tap, as on Android: saved to To read, a message with Undo; the toolbar then has Archive, Like and Tags.
  const saveArticle = () => {
    const saved = article.link ? app.saveArticle(article.link, article.title, false) : null;
    if (saved) onMessage(t("savedTo").replace("{place}", () => t("toRead")), { label: t("undo"), run: () => app.undoSave(saved.key, saved.undo) });
  };
  const [menuOpen, setMenuOpen] = useState(false);
  // Remove from Saved, from ⋮: asks first; once removed, the reader closes.
  const [removing, setRemoving] = useState(false);
  useEscape(menuOpen, () => setMenuOpen(false));
  // Its first entry takes the focus; closed, the button that opened it has it again.
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    if (menu.current) menuEntries(menu.current)[0]?.focus();
    return () => {
      if (!document.activeElement || document.activeElement === document.body) giveFocusBack(null);
    };
  }, [menuOpen]);
  const [reportOpen, setReportOpen] = useState(false);
  // Highlights (#102): those of the article's item; one open, a new one waiting for its note, the list.
  const highlights = found?.highlights ?? NO_HIGHLIGHTS;
  // A saved article's highlights made in Instapaper's own apps come in when it opens (#164).
  const lookKey = found?.readingList ? found.key : null;
  useEffect(() => {
    if (lookKey) app.lookAtHighlights(lookKey);
  }, [lookKey]);
  const anchors = useAnchors(html, highlights);
  const [openHighlight, setOpenHighlight] = useState<string | null>(null);
  const [draft, setDraft] = useState<Highlight | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const opened = openHighlight ? highlights.find((h) => h.id === openHighlight) : undefined;

  // Reading progress of a saved article, as on Android: back where it was left when it opens (once
  // its text is there), and where it is now when it is left or the tab goes to the background.
  const page = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const position = useRef<number | null>(null);
  /** Where it opened, or was last stored: staying there stores nothing. */
  const known = useRef<number | null>(null);
  /** Until when, and to where, the page goes back again as its pictures come in and make it longer; null once the reader moved. */
  const settling = useRef<{ progress: number; until: number } | null>(null);
  const progressKey = saved?.key ?? null;
  const startAt = saved?.progress ?? 0;
  const stored = useRef(startAt);
  useEffect(() => void (stored.current = startAt), [startAt]);
  const textReady = !useFull || !!loaded;
  // What a saved article lacks (its picture, a title from another device), once it is opened, as on Android.
  useEffect(() => void (progressKey && app.describe(progressKey)), [progressKey]);
  // So that space, Page Down and the arrow keys read on at once.
  useEffect(() => page.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const el = page.current;
    // Not saved, or not anymore: saved again it starts anew.
    if (!progressKey) {
      restored.current = false;
      known.current = null;
    }
    if (!progressKey || !el || restored.current || !textReady) return;
    restored.current = true;
    // After a reload the place may not have been stored in time.
    const left = takePlace(progressKey, startAt);
    if (left !== null) app.setProgress(progressKey, left);
    const top = scrollFor(left ?? startAt, el.scrollHeight, el.clientHeight);
    if (top !== null) el.scrollTop = top;
    settling.current = top === null ? null : { progress: left ?? startAt, until: Date.now() + SETTLE_MS };
    position.current = positionOf(el.scrollTop, el.scrollHeight, el.clientHeight);
    // Saved while reading it: nothing was stored yet, so where the reader is is new.
    known.current = (left ?? startAt) === 0 ? 0 : position.current;
  }, [progressKey, startAt, textReady, html]);
  useEffect(() => {
    const el = page.current;
    if (!progressKey || !el) return;
    const onScroll = () => {
      if (restored.current) position.current = positionOf(el.scrollTop, el.scrollHeight, el.clientHeight);
    };
    const onMoved = () => void (settling.current = null);
    const onPicture = () => {
      if (!settling.current) return;
      if (Date.now() > settling.current.until) return void (settling.current = null);
      const top = scrollFor(settling.current.progress, el.scrollHeight, el.clientHeight);
      if (top !== null) el.scrollTop = top;
      // The page got longer, the reader stayed: nothing to store.
      known.current = position.current = positionOf(el.scrollTop, el.scrollHeight, el.clientHeight);
    };
    const report = () => {
      const now = progressToStore(known.current, position.current);
      if (now === null) return;
      known.current = now;
      app.setProgress(progressKey, now);
    };
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return restored.current ? forgetPlace() : undefined;
      const now = progressToStore(known.current, position.current);
      if (now !== null) keepPlace(progressKey, now, stored.current);
      report();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    // A picture's "load" doesn't bubble.
    el.addEventListener("load", onPicture, true);
    for (const name of MOVES) el.addEventListener(name, onMoved, { passive: true });
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("load", onPicture, true);
      for (const name of MOVES) el.removeEventListener(name, onMoved);
      document.removeEventListener("visibilitychange", onHidden);
      report();
    };
  }, [progressKey]);

  return (
    <article className="relative flex h-full min-w-0 flex-col print:block" aria-label={article.title}>
      <div className="flex flex-wrap items-center justify-end gap-1 border-b px-2 py-2 print:hidden">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label={t("back")} className="lg:hidden">
          <ArrowLeft />
        </Button>
        <div className="flex-1" />
        {/* The article in your library and Share, then this reading (#139): Aa and ⋮. */}
        <LibraryBar
          item={saved}
          onSave={article.link && !saved ? saveArticle : null}
          onShare={article.link ? () => share(article.title, article.link!, found) : null}
          // A saved article shows its highlights under the title; the toolbar only for one not saved.
          highlightCount={saved ? 0 : highlights.length}
          onHighlights={() => setListOpen(true)}
          onArchived={(undo) => {
            // As on Android: the article stays open; a message says so, with Undo.
            onMessage(t("archived"), { label: t("undo"), run: undo });
          }}
        />
        <Button variant="ghost" size="icon" onClick={() => setTextOpen(true)} aria-label={t("textSettings")} title={t("textSettings")}>
          <ALargeSmall />
        </Button>
        <div className="relative">
          <Button variant="ghost" size="icon" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-label={t("moreOptions")} title={t("moreOptions")}>
            <EllipsisVertical />
          </Button>
          {menuOpen ? (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} aria-hidden="true" />
              <div role="menu" aria-label={t("moreOptions")} ref={menu} onKeyDown={(e) => (e.key === "Tab" ? setMenuOpen(false) : menuKeys(e))} className="absolute right-0 z-30 mt-1 w-60 max-w-[calc(100vw-1rem)] rounded-md border bg-card p-1 shadow-md">
                {saved ? <MenuItem icon={<Tag />} label={t("tags")} onClick={() => app.openTopics(saved.key)} close={() => setMenuOpen(false)} className={NARROW_ONLY} /> : null}
                {/* What it offers follows readerMenu: a saved article's menu as soon as it is saved. */}
                {readerMenu({ feedArticle: !fromSaved, saved: !!saved, hasLink: !!article.link, canLoad, longText, newsletter: newsletter || isNewsletterEmail(article.link), canUnsubscribe: canUnsubscribe(current) && !!sender, isPrivate: instapaperBookmarkId(article.link) !== null }).map((entry) => {
                  const close = () => setMenuOpen(false);
                  switch (entry) {
                    case "markRead":
                      return <MenuItem key={entry} icon={current.read ? <Circle /> : <CircleCheck />} label={current.read ? t("markUnread") : t("markRead")} onClick={() => app.toggleRead(current)} close={close} />;
                    case "toggleText":
                      return <MenuItem key={entry} icon={<FileText />} label={useFull ? t("showFeedText") : t("showFull")} onClick={() => setUseFull(!useFull)} close={close} />;
                    case "openWebsite":
                    case "originalEmail":
                      return (
                        <a
                          key={entry}
                          role="menuitem"
                          href={article.link!}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={close}
                          className="flex w-full items-center gap-3 px-3 py-2 text-sm hover:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                        >
                          <ExternalLink />
                          {entry === "originalEmail" ? t("showOriginalEmail") : t("openWebsite")}
                        </a>
                      );
                    case "unsubscribe":
                      return (
                        <MenuItem
                          key={entry}
                          icon={<MailMinus />}
                          label={t("newsletterUnsubscribe")}
                          onClick={() => {
                            const own = senderOfArticle(rules, app.get().library.articles, current);
                            if (own) void app.unsubscribeSender(own, current);
                          }}
                          close={close}
                        />
                      );
                    case "report":
                      return <MenuItem key={entry} icon={<Flag />} label={t("reportMenu")} onClick={() => setReportOpen(true)} close={close} />;
                    case "remove":
                      return <MenuItem key={entry} icon={<Trash2 />} label={t("savedRemove")} onClick={() => setRemoving(true)} close={close} />;
                  }
                })}
              </div>
            </>
          ) : null}
        </div>
      </div>
      <Dialog open={textOpen} onOpenChange={setTextOpen} title={t("textSettings")} closeLabel={t("close")}>
        <Group>
          <ReaderStyleControls />
        </Group>
      </Dialog>
      <div ref={page} tabIndex={-1} className={cn("min-h-0 flex-1 overflow-y-auto print:overflow-visible outline-none bg-card text-foreground", pageClass(style, appDark))}>
        <div className="mx-auto max-w-2xl px-5 pt-8 pb-16">
          {/* The dot stands left of the date: on a line of its own that is outside this box, and gone. */}
          <div className="-m-1 mb-2 overflow-hidden p-1 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-4">
            {/* A newsletter shows who sent it, with their website's icon. */}
            {sender && newsletter ? (
              // A newsletter's sender opens its page (rename, unsubscribe), as on Android.
              <button
                type="button"
                className="flex max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label={t("newsletterSenderAbout").replace("{name}", () => sender.title)}
                onClick={() => {
                  const own = senderOfArticle(rules, app.libraryNow().articles, article);
                  if (own) app.openSenderPage(own);
                }}
              >
                <FeedIcon feed={sender} className="size-5" envelopeBadge={hasEnvelopeBadge(feed, sender)} />
                <span className="truncate font-medium text-foreground">{sender.title}</span>
              </button>
            ) : !(sender ?? feed) ? null : (
              <span className="flex max-w-full min-w-0 items-center gap-2">
                <FeedIcon feed={sender ?? feed} className="size-5" envelopeBadge={hasEnvelopeBadge(feed, sender)} />
                <span className="truncate font-medium text-foreground">{(sender ?? feed)?.title}</span>
              </span>
            )}
            <span className="relative">
              <span aria-hidden="true" className="absolute -start-2.5">
                ·
              </span>
              <time dateTime={new Date(sortTime(article)).toISOString()}>{formatDateTime(sortTime(article))}</time>
            </span>
          </div>
          </div>
          <h1 dir="auto" className={cn("text-3xl leading-tight font-bold wrap-anywhere", style.font === "serif" ? "font-serif" : "font-sans")}>
            {/* The title opens the article on its website, as on Android. */}
            {article.link ? (
              <a href={article.link} target="_blank" rel="noopener noreferrer" title={t("readOnWebsite")} className="hover:underline">
                {article.title}
              </a>
            ) : (
              article.title
            )}
          </h1>
          {article.author && !sender ? <p className="mt-2 text-sm wrap-anywhere text-muted-foreground">{article.author}</p> : null}
          {/* A saved article: + Note (without a note) and its highlights, as on Android; the note
              below, clicked to edit. Its tags are the toolbar's Tags button. */}
          {saved ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                {saved.note.trim() ? null : (
                  <button type="button" className={cn(chip, "hover:bg-muted")} onClick={() => app.openNote(saved.key)}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t("note")}
                  </button>
                )}
                {highlights.length > 0 ? (
                  <button type="button" className={cn(chip, "hover:bg-muted")} onClick={() => setListOpen(true)}>
                    <Quote className="size-4" aria-hidden="true" />
                    {plural("highlightsCount", highlights.length)}
                  </button>
                ) : null}
              </div>
              {saved.note.trim() ? (
                <button type="button" onClick={() => app.openNote(saved.key)} className="block w-full cursor-pointer rounded-lg bg-muted px-4 py-3 text-left text-sm wrap-anywhere whitespace-pre-line hover:bg-muted/80">
                  {saved.note}
                </button>
              ) : null}
            </div>
          ) : null}
          {showHero ? (
            <button
              type="button"
              aria-label={t("viewImage")}
              className="mt-6 block w-full cursor-zoom-in overflow-hidden rounded-lg"
              onClick={() => setViewing({ src: article.imageUrl!, alt: "" })}
            >
              <img
                src={article.imageUrl!}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full bg-muted object-cover"
                onError={(e) => (e.currentTarget.parentElement!.style.display = "none")}
              />
            </button>
          ) : null}
          {useFull && !loaded ? <p className="mt-6 text-sm text-muted-foreground">{t("loadingFull")}</p> : null}
          {useFull && loaded && !loaded.html ? (
            // Why the full article isn't here, with the way to read it all the same.
            <Alert
              tone="warning"
              className="mt-6"
              action={
                article.link ? (
                  <div className="flex flex-wrap gap-2">
                    {loaded.blocked ? null : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          // The button goes: the page keeps the focus.
                          page.current?.focus({ preventScroll: true });
                          // The place is looked up again, in the whole text.
                          restored.current = false;
                          setFull(null);
                        }}
                      >
                        {t("retry")}
                      </Button>
                    )}
                    <Button variant="outline" size="sm" asChild>
                      <a href={article.link} target="_blank" rel="noopener noreferrer">
                        <ExternalLink />
                        {t("readOnWebsite")}
                      </a>
                    </Button>
                  </div>
                ) : null
              }
            >
              {t(loaded.blocked ? "fullBlocked" : "fullFailed")}
            </Alert>
          ) : null}
          <HighlightedText
            html={html}
            className="article mt-6"
            style={textStyle(style)}
            highlights={link ? highlights : null}
            onAdd={(h, withNote) => (withNote ? setDraft(h) : link && app.addHighlight(link, article.title, h))}
            onOpen={setOpenHighlight}
            onImage={(src, alt) => setViewing({ src, alt })}
          />
        </div>
      </div>
      {removing && saved ? (
        <RemoveDialog
          item={saved}
          open
          onClose={() => setRemoving(false)}
          onRemoved={() => {
            onMessage(t("savedRemoved"));
            onBack();
          }}
        />
      ) : null}
      {opened && found ? (
        <HighlightDialog
          key={opened.id}
          highlight={opened}
          anchor={anchors.get(opened.id)}
          onSave={(note, before) => note.trim() !== before && app.setHighlightNote(found.key, opened.id, note)}
          onRemove={() => app.removeHighlight(found.key, opened.id)}
          onClose={() => setOpenHighlight(null)}
        />
      ) : null}
      {draft && link ? (
        <HighlightDialog highlight={draft} anchor={undefined} onSave={(note) => app.addHighlight(link, article.title, { ...draft, note: note.trim() })} onRemove={null} onClose={() => setDraft(null)} />
      ) : null}
      {listOpen ? (
        <HighlightsDialog
          highlights={highlights}
          anchors={anchors}
          notCopied={found ? instapaperNotCopied[found.key] : undefined}
          onOpen={(id) => {
            setListOpen(false);
            setOpenHighlight(id);
          }}
          onClose={() => setListOpen(false)}
        />
      ) : null}
      {viewing ? <ImageViewer src={viewing.src} alt={viewing.alt} onClose={() => setViewing(null)} /> : null}
      {shareDialog}
      {reportOpen && article.link ? <ReportDialog link={article.link} html={fullHtml ?? feedHtml} onClose={() => setReportOpen(false)} /> : null}
    </article>
  );
}

function MenuItem({ icon, label, onClick, close, className }: { icon: React.ReactNode; label: string; onClick: () => void; close: () => void; className?: string }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        close();
        onClick();
      }}
      className={cn("flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground", className)}
    >
      {icon}
      {label}
    </button>
  );
}

/** The article's HTML made safe to show, worked out again only when it changes. */
function useSanitized(html: string, base: string, showImages: boolean, newsletter: boolean): string {
  return useMemo(() => sanitizeArticle(html, base, showImages, newsletter), [html, base, showImages, newsletter]);
}

const REPORT_LABELS: Record<ReportProblem, Key> = { textMissing: "reportTextMissing", junkLeft: "reportJunk", picturesWrong: "reportPictures", other: "reportOther" };

/**
 * Report a problem with this article (#181): what is wrong and an optional comment. Send opens a
 * pre-filled GitHub issue in a new tab, where the user submits it, with the text the reader shows
 * (#251); a text too long for the address is cut short there and copied whole to paste.
 */
function ReportDialog({ link, html, onClose }: { link: string; html: string; onClose: () => void }) {
  const [problem, setProblem] = useState<ReportProblem>("textMissing");
  const [comment, setComment] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("reportTitle")}
      closeLabel={t("close")}
      cancel={t("cancel")}
      footer={
        <>
          <Button
            onClick={() => {
              const text = textOf(html);
              const { url, cut } = report(link, problem, comment, "Web", "", text);
              if (cut) void navigator.clipboard?.writeText(text).catch(() => undefined);
              window.open(url, "_blank", "noopener,noreferrer");
              onClose();
            }}
          >
            {t("reportSend")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div role="radiogroup" aria-label={t("reportTitle")} className="space-y-1">
          {(Object.keys(REPORT_PROBLEMS) as ReportProblem[]).map((p) => (
            <label key={p} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-sm hover:bg-muted">
              <input type="radio" name="report-problem" checked={problem === p} onChange={() => setProblem(p)} className="accent-primary" />
              {t(REPORT_LABELS[p])}
            </label>
          ))}
        </div>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{t("reportComment")}</span>
          <textarea
            value={comment}
            maxLength={MAX_REPORT_COMMENT}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
        </label>
        <p className="text-xs text-muted-foreground">{t("reportHint")}</p>
      </div>
    </Dialog>
  );
}

