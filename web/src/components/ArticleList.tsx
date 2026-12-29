import { Plus, Archive, ArchiveRestore, Bell, BookOpen, CheckCheck, Circle, CircleCheck, ExternalLink, Folder as FolderGlyph, Heart, Highlighter, Link2, Mail, Newspaper, Quote, RefreshCw, Rss, Search, Settings as SettingsIcon, Share2, StickyNote, Tag as TagIcon, Trash2, type LucideIcon } from "lucide-react";
import { Fragment, memo, useEffect, useMemo, useRef, useState } from "react";
import { useListPlace } from "./useListPlace";
import { headerHidden } from "@/lib/header";
import { app, useApp, useSettings } from "@/lib/app";
import { useListedLibrary, useSenderRules } from "./useListed";
import { senderChips, senderFeed, senderOfArticle, senderSelection, shownSender, type SenderRule } from "@/lib/newsletterSenders";
import { snippet } from "@/lib/html";
import { dayLabel, plural, t } from "@/lib/i18n";
import { allOffline, articleKey, articlesInTab, chipTag, feedTabOf, refreshFailures, sameSelection, showsUnreadDot, someNames, sortTime, unreadByFeed, unreadInTag, unreadKeys, type Article, type Feed, type Library, type Selection } from "@/lib/library";
import { chipTags, isPlainFilter, itemArticle, itemArticleKey, noteOf, savedItems, showsLiked, showsNewsletters, showsNotes, sourceOf, withoutChips, type NoteContent } from "@/lib/saved";
import { hasUnreadNewsletter } from "@/lib/newsletters";
import { hasEnvelopeBadge, isNewsletterFeed } from "@/lib/newsletterAddresses";
import { NewDot } from "./NewDot";
import { sharedByLabel } from "@/lib/sharing";
import { inboxItems } from "@/lib/inbox";
import { savedArticleKeys, type Item, type SharedBy } from "@/lib/items";
import { Avatar } from "./ShareWithUser";
import { useShare } from "./useShare";
import { arrivedAbove, cardParts, FIRST_ROWS, firstWhere, MARK_AFTER_MS, moreRows, rowsShown, CAUGHT_UP_FADE_DISTANCE, CAUGHT_UP_POP_MS, caughtUpAlpha, caughtUpHeight, caughtUpProgress, reachedCaughtUp, scrolledPast, showsCaughtUpEnd } from "@/lib/scrollRead";
import { FeedIcon } from "./FeedIcon";
import { EmailLinkForm } from "./Dialogs";
import { feedChipRow, sendersOf, showsFeedChip, topicIcons } from "@/lib/topics";
import { FolderIcon } from "./FolderIcon";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { cn } from "./ui/cn";
import { WithRowMenu } from "./RowMenu";
import { FeedViewSwitch, SavedViewSwitch } from "./ViewSwitch";
import { dragMove, dragStart, type Drag } from "@/lib/dragScroll";
import { FilterChip } from "./ui/chip";
import { extensionPresent } from "@/lib/extension";

type ListProps = {
  openKey: string | null;
  onOpen: (a: Article) => void;
  /** Settings, from the search bar on a phone-sized window (the sidebar has it on a wide one). */
  onSettings: () => void;
  onAddFeed: () => void;
  /** The search bar's +, the same in every place: Subscribe to feed or Save article. */
  onAdd: () => void;
  onImport: () => void;
  onUndo: (keys: Set<string>) => void;
  /** Opens Search (the title bar's button, #183). */
  onSearch: () => void;
  /** A message at the bottom, with at most one action (Undo). */
  onMessage: (text: string, action?: { label: string; run: () => void }) => void;
  /** Saved from a row's menu in one tap: the message says where it went, with Open. */
  onSaved: (key: string) => void;
  /** An empty newsletter feed's Show address: the Newsletters page on that feed's tag. */
  onShowNewsletterAddress?: (feedUrl: string) => void;
};

/** A row menu's Save: one tap, no sheet (2026-11-02), as on Android; the message then has Open. */
function saveFromMenu(url: string, title: string, onSaved: ListProps["onSaved"]) {
  const saved = app.saveArticle(url, title, false);
  if (saved) onSaved(saved.key);
}

/** The articles of the chosen feed, folder or All articles, Saved, or the inbox (#246). */
export function ArticleList(props: ListProps) {
  const { selection, inboxOpen } = useApp();
  return inboxOpen ? (
    <InboxArticles openKey={props.openKey} onOpen={props.onOpen} onMessage={props.onMessage} onSaved={props.onSaved} onAdd={props.onAdd} onSearch={props.onSearch} onSettings={props.onSettings} />
  ) : selection.kind === "saved" ? (
    <SavedArticles openKey={props.openKey} onOpen={props.onOpen} onSettings={props.onSettings} onSearch={props.onSearch} onMessage={props.onMessage} onAdd={props.onAdd} />
  ) : (
    <FeedArticles {...props} />
  );
}

/** A newsletter row's menu entry about its sender, as on Android: its page; none for other articles. */
function senderMenu(rules: SenderRule[], feed: Feed | undefined, article: Article) {
  if (!isNewsletterFeed(article.feedUrl)) return [];
  const name = shownSender(rules, feed, article)?.title;
  if (!name) return [];
  const senderNow = () => senderOfArticle(rules, app.libraryNow().articles, article);
  return [{ icon: <Mail />, label: t("newsletterSenderAbout").replace("{name}", () => name), onClick: () => app.openSenderPage(senderNow()) }];
}

/** What the feed list showed and what was on screen, for new articles arriving above (#394). */
const feedListShown: { current: { selection: Selection; keys: string[] } | null } = { current: null };
const feedListOnScreen: { current: string[] } = { current: [] };
/** New articles came in above while the list was hidden: it goes to the top when it shows. */
const feedListToTop = { current: false };

/** How many rows of which list were shown, so coming back finds the list as long as it was. */
const feedRows: { current: { list: string; count: number } } = { current: { list: "", count: 0 } };
/** The same for Saved. */
const savedRows: typeof feedRows = { current: { list: "", count: 0 } };

const keepRows = (kept: typeof feedRows, rows: (typeof feedRows)["current"]) => {
  kept.current = rows;
};

/** How many rows of a list are drawn: it grows while you scroll (put `endOfRows` after the last row). */
function useGrowingRows(keptRows: typeof feedRows, listId: string, openIndex: number, total: number, listRef: React.RefObject<HTMLDivElement | null>) {
  const [grown, setGrown] = useState(keptRows.current);
  const count = rowsShown(grown.list === listId ? grown.count : 0, openIndex, total);
  // Rows that came for the open article (j far down) stay when it closes, or the list would jump up.
  if (count > FIRST_ROWS && (grown.list !== listId || grown.count < count)) setGrown({ list: listId, count });
  useEffect(() => {
    keepRows(keptRows, grown);
  }, [keptRows, grown]);
  const more = count < total;
  const endOfRows = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const end = endOfRows.current;
    if (!end || !more) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // Several when it moved in and out between two looks: only the last says where it is now.
        if (!entries.at(-1)?.isIntersecting) return;
        setGrown({ list: listId, count: moreRows(count) });
      },
      { root: listRef.current, rootMargin: "1500px" },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [more, count, listId, listRef]);
  return { count, more, endOfRows };
}

interface RowActions {
  onOpen: (a: Article) => void;
  onSaved: (key: string) => void;
  share: (title: string, link: string) => void;
}

/** One article in the feed list, with its menu. Drawn again only when something of its own changes. */
const FeedRow = memo(function FeedRow({
  article: a,
  feed,
  showFeedName,
  open,
  saved,
  actions,
}: {
  article: Article;
  feed: Feed | undefined;
  showFeedName: boolean;
  open: boolean;
  saved: boolean;
  actions: RowActions;
}) {
  const rules = useSenderRules();
  return (
    <li>
      {/* Right-click or press and hold (#221): read or unread, Save, Share; a newsletter also its sender's page and Mute. */}
      <WithRowMenu
        items={[
          { icon: a.read ? <Circle /> : <CircleCheck />, label: a.read ? t("markUnread") : t("markRead"), onClick: () => app.toggleRead(a) },
          ...(a.link
            ? [
                { icon: <BookOpen />, label: t("save"), onClick: () => saveFromMenu(a.link!, a.title, actions.onSaved) },
                { icon: <Share2 />, label: t("share"), onClick: () => actions.share(a.title, a.link!) },
              ]
            : []),
          ...senderMenu(rules, feed, a),
        ]}
      >
        <Row
          article={a}
          feed={showFeedName ? feed : undefined}
          open={open}
          onOpen={() => actions.onOpen(a)}
          saved={saved}
          onToggleRead={() => app.toggleRead(a)}
          onFeedClick={() => app.select({ kind: "feed", feedUrl: a.feedUrl })}
        />
      </WithRowMenu>
    </li>
  );
});

function FeedArticles({ openKey, onOpen, onSettings, onAddFeed, onAdd, onImport, onUndo, onSearch, onMessage, onSaved, onShowNewsletterAddress }: ListProps) {
  const { selection, settings, readThisVisit, refreshing, loaded, problems, account } = useApp();
  // The list, its counts and chips without the articles the hidden words leave out (#277).
  const library = useListedLibrary();
  const listRef = useRef<HTMLDivElement>(null);
  const [share, shareDialog] = useShare((text) => onMessage(text));
  // Feeds' views, as on Android: Unread and All (the switch above the list, or in the sidebar).
  const tab = feedTabOf(settings.unreadOnly);
  const articles = useMemo(() => articlesInTab(library, selection, tab, readThisVisit), [library, selection, tab, readThisVisit]);
  const feeds = useMemo(() => new Map(library.feeds.map((f) => [f.url, f])), [library.feeds]);
  const savedKeys = useMemo(() => savedArticleKeys(library), [library]);
  const unread = unreadKeys(library, selection).size;
  // One chip row, as on Android: the topics with something in the state shown, or the topic chosen
  // and its feeds.
  const rules = useSenderRules();
  // A newsletter feed picked: its senders as chips after it, as on Android.
  const senders = useMemo(() => senderChips(rules, library, selection, settings.unreadOnly), [rules, library, selection, settings.unreadOnly]);
  const row = useMemo(() => feedChipRow(library, tab, selection, senders), [library, tab, selection, senders]);
  const unreadPerFeed = useMemo(() => unreadByFeed(library), [library]);
  const feedDot = (f: Feed) => showsUnreadDot(tab, unreadPerFeed.get(f.url) ?? 0);
  const title =
    selection.kind === "folder"
      ? (library.folders.find((f) => f.id === selection.folderId)?.title ?? "")
      : selection.kind === "feed"
        ? (feeds.get(selection.feedUrl)?.title ?? "")
        : selection.kind === "sender"
          ? (row.senders.find((s) => s.key === selection.key)?.name ?? feeds.get(selection.feedUrl)?.title ?? "")
          : t("allArticles");
  // The list grows while you scroll (rowsShown): thousands of rows at once made the page slow.
  const listId = `${JSON.stringify(selection)} ${tab}`;
  const openIndex = useMemo(() => (openKey === null ? -1 : articles.findIndex((a) => articleKey(a) === openKey)), [articles, openKey]);
  const { count, more, endOfRows } = useGrowingRows(feedRows, listId, openIndex, articles.length, listRef);
  const days = useMemo(() => groupByDay(articles.slice(0, count)), [articles, count]);
  // The rows keep the same actions, so only the rows that changed are drawn again.
  const latest = useRef({ onOpen, onSaved, share });
  useEffect(() => {
    latest.current = { onOpen, onSaved, share };
  });
  const [actions] = useState<RowActions>(() => ({
    onOpen: (a) => latest.current.onOpen(a),
    onSaved: (key) => latest.current.onSaved(key),
    share: (title, link) => latest.current.share(title, link),
  }));
  // One feed shows no feed name, except a newsletter feed, which mixes many senders.
  const showFeedName = selection.kind === "feed" ? isNewsletterFeed(selection.feedUrl) : selection.kind !== "sender";

  // Mark as read on scroll: once per frame, the unread articles that scrolled off the top, of
  // those that were on screen (#157), so new ones arriving above are never marked unseen.
  const frame = useRef(0);
  const seen = useRef(new Set<string>());
  const rowsOf = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>("[data-key]"));
  /** The rows on screen now, from the first to after the last. They are in order, so only a few are measured. */
  const onScreen = (list: HTMLElement) => {
    const box = list.getBoundingClientRect();
    const rows = rowsOf(list);
    const first = firstWhere(rows.length, (i) => rows[i].getBoundingClientRect().bottom > box.top);
    const after = firstWhere(rows.length, (i) => rows[i].getBoundingClientRect().top >= box.bottom);
    return { rows, first, after };
  };
  const noteSeen = (list: HTMLElement) => {
    const { rows, first, after } = onScreen(list);
    for (const row of rows.slice(first, after)) seen.current.add(row.dataset.key!);
    return first;
  };
  useEffect(() => {
    if (settings.markReadOnScroll && listRef.current) noteSeen(listRef.current);
  }, [articles, settings.markReadOnScroll]);
  // New articles arriving above the ones on screen (a refresh on coming back, another device)
  // bring the list back to the top, so they aren't hidden above it and marked read unseen (#394).
  // `feedListOnScreen` is what was on screen before they came in (the browser keeps the list in place).
  // Back from Saved, the Inbox or Search: the list where it was, as on Android.
  useListPlace(listRef, "feeds", JSON.stringify(selection));
  const noteOnScreen = (list: HTMLElement) => {
    // Under an article opened meanwhile nothing is on screen: what was still counts.
    if (list.clientHeight === 0) return;
    const { rows, first, after } = onScreen(list);
    feedListOnScreen.current = rows.slice(first, after).map((row) => row.dataset.key!);
  };
  useEffect(() => {
    const list = listRef.current;
    const keys = articles.map(articleKey);
    const before = feedListShown.current && sameSelection(feedListShown.current.selection, selection) ? feedListShown.current.keys : null;
    feedListShown.current = { selection, keys };
    // On a phone the list is hidden while an article is open: it can't scroll then, so it goes to
    // the top as soon as it shows again, and what was on screen stays as it was.
    const shown = list !== null && list.clientHeight > 0;
    if (list && before && arrivedAbove(before, keys, feedListOnScreen.current)) {
      if (shown) list.scrollTo({ top: 0 });
      else feedListToTop.current = true;
      // A fresh list: what was read this visit leaves it, as after a refresh.
      app.newArticlesOnTop();
    }
    if (list && shown) noteOnScreen(list);
  }, [articles, selection]);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      if (!feedListToTop.current || list.clientHeight === 0) return;
      feedListToTop.current = false;
      list.scrollTo({ top: 0 });
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);
  const header = useCollapsingHeader();
  // Mark as read on scroll, in Unread: All caught up after the last article, as tall as the list's
  // window, so you can just keep scrolling and the last articles go past the top too, as on
  // Android. It comes in over the last stretch; scrolled all the way, its check settles and the list
  // turns into the All caught up page.
  const caughtUpEnd = !more && showsCaughtUpEnd(settings.markReadOnScroll, settings.unreadOnly, articles.length);
  const endRef = useRef<HTMLDivElement>(null);
  const [listHeight, setListHeight] = useState(0);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !caughtUpEnd) return;
    const observer = new ResizeObserver(() => setListHeight(list.clientHeight));
    observer.observe(list);
    return () => observer.disconnect();
  }, [caughtUpEnd]);
  // Which list was scrolled into All caught up: another feed, tag or view starts afresh.
  const [caughtUpIn, setCaughtUpIn] = useState<string | null>(null);
  const reached = useRef(false);
  const takeOver = useRef(0);
  useEffect(() => {
    reached.current = false;
    window.clearTimeout(takeOver.current);
  }, [listId, caughtUpEnd]);
  useEffect(() => () => window.clearTimeout(takeOver.current), []);
  const followCaughtUp = (list: HTMLElement) => {
    const end = endRef.current;
    if (!end) return;
    const top = end.getBoundingClientRect().top - list.getBoundingClientRect().top;
    end.style.opacity = String(caughtUpAlpha(caughtUpProgress(top, CAUGHT_UP_FADE_DISTANCE, top + list.scrollTop)));
    if (reached.current || !reachedCaughtUp(top)) return;
    reached.current = true;
    setCaughtUpIn(listId);
    takeOver.current = window.setTimeout(() => {
      markPassed();
      app.finishScrollRead();
      setCaughtUpIn(null);
      header.show();
    }, CAUGHT_UP_POP_MS);
  };
  // Marked together once the scrolling rests: marking each one as it passed drew the list again all the time.
  const passed = useRef(new Set<string>());
  const marking = useRef(0);
  const markPassed = () => {
    window.clearTimeout(marking.current);
    if (passed.current.size === 0) return;
    const keys = passed.current;
    passed.current = new Set();
    app.markScrolledPast(keys);
  };
  useEffect(() => {
    // Leaving the page, or this list for another place, marks what was passed too.
    // Hidden comes before gone: a browser closing the page may not finish what starts at pagehide.
    const hidden = () => document.visibilityState === "hidden" && markPassed();
    window.addEventListener("pagehide", markPassed);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", markPassed);
      document.removeEventListener("visibilitychange", hidden);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      markPassed();
    };
  }, []);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const list = e.currentTarget;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      noteOnScreen(list);
      if (!settings.markReadOnScroll) return;
      const first = noteSeen(list);
      for (const key of scrolledPast(articles, first, seen.current)) passed.current.add(key);
      window.clearTimeout(marking.current);
      if (passed.current.size > 0) marking.current = window.setTimeout(markPassed, MARK_AFTER_MS);
      followCaughtUp(list);
    });
  };

  // Mark all as read under the last article, in Unread and All alike while something is unread
  // (2026-11-07; Android has it in a floating toolbar, which the web's design doesn't use). Clicked
  // only: pulling past the end is Android's touch gesture, which makes no sense with a mouse (2026-11-05).
  const markAllShown = library.feeds.length > 0 && unread > 0 && days.length > 0 && !more;
  const showAddress = onShowNewsletterAddress ? (f: Feed) => onShowNewsletterAddress(f.url) : undefined;
  // The Newsletters chip is chosen only for the feed itself, not while one of its senders is.
  const chosenFeedOnly = selection.kind === "feed" ? selection.feedUrl : null;
  // After a newsletter feed's chip, its senders, each a chip of its own like a feed (as on Android):
  // one tapped shows it alone, tapped again goes back (its topic, or everything).
  const senderChipsAfter = (feed: Feed, back: Selection) =>
    sendersOf(row, feed.url).map((sender) => {
      const on = selection.kind === "sender" && selection.feedUrl === sender.feedUrl && sender.key === row.chosenSender;
      const shown = senderFeed(sender, feed);
      return (
        // Right-click or press and hold: the sender's page, as Android's long press.
        <WithRowMenu key={`${sender.feedUrl} ${sender.key}`} items={[{ icon: <Mail />, label: t("newsletterSenderAbout").replace("{name}", () => sender.name), onClick: () => app.openSenderPage(sender) }]}>
          <FilterChip selected={on} onClick={() => app.select(on ? back : senderSelection(sender))}>
            <FeedIcon feed={shown} className="size-4" envelopeBadge={!isNewsletterFeed(shown.url)} />
            <span className="max-w-48 truncate">{sender.name}</span>
            {showsUnreadDot(tab, sender.unread) ? <NewDot label={t("unread")} /> : null}
          </FilterChip>
        </WithRowMenu>
      );
    });
  // Signed in every account has a feed for newsletters, which no one added; chosen itself it has a screen of its own.
  const noFeeds =
    library.feeds.length === 0 ||
    (library.articles.length === 0 && library.feeds.every((feed) => isNewsletterFeed(feed.url)) && !(selection.kind === "feed" && isNewsletterFeed(selection.feedUrl)));
  return (
    <section className="relative flex h-full min-w-0 flex-col" aria-label={title}>
      <CollapsingHeader hidden={header.hidden} onShow={header.show}>
      <SearchBar onSettings={onSettings} onSearch={onSearch} onAdd={onAdd} />
      {library.feeds.length > 0 ? (
        <>
          <FeedViewSwitch className="mx-4 mt-1 mb-0 lg:hidden" />
          {/* Only when a chip would narrow the list (a single one covering it all is left out). */}
          {row.shown ? (
            <TagChips
              icons={topicIcons(library)}
              tags={row.topics}
              // A folder picked in the menu lights up its chip: the folder's name is its feeds' tag.
              selected={row.chosenTopic ?? chipTag(library, selection)}
              // Tapping the chosen topic (or its feed's) lets go: the topics come back.
              onSelect={(tag) => app.select(tag === null ? { kind: "all" } : { kind: "tag", tag })}
              // In All, a dot on the chips with something unread (in Unread they all have).
              dotted={(tag) => showsUnreadDot(tab, unreadInTag(library, unreadPerFeed, tag))}
              // After the topics and a divider, as on Android: the chosen topic's feeds (one tapped
              // shows it alone, tapped again the topic), or else the feeds without a topic.
              after={
                row.chosenTopic !== null
                  ? feedChipList(row.feeds, chosenFeedOnly, (f, on) => app.select(on ? { kind: "tag", tag: row.chosenTopic! } : { kind: "feed", feedUrl: f.url }), feedDot, showAddress, (f) =>
                      senderChipsAfter(f, { kind: "tag", tag: row.chosenTopic! }),
                      (f) => showsFeedChip(row, f.url),
                    )
                  : feedChipList(row.loose, chosenFeedOnly, (f, on) => app.select(on ? { kind: "all" } : { kind: "feed", feedUrl: f.url }), feedDot, showAddress, (f) => senderChipsAfter(f, { kind: "all" }), (f) => showsFeedChip(row, f.url))
              }
            />
          ) : null}
        </>
      ) : null}
      </CollapsingHeader>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-6"
        role="feed"
        aria-busy={refreshing}
        onScroll={(e) => {
          header.onScroll(e);
          onScroll(e);
        }}
        ref={listRef}
      >
        {/* Along with the list: in a low window it would leave no room for the articles. */}
        {library.feeds.length > 0 ? <RefreshFailures library={library} problems={problems} /> : null}
        {!loaded || (refreshing && library.articles.length === 0) ? (
          <Skeletons />
        ) : library.feeds.length === 0 && !account ? (
          // The first screen, signed out: the Content account first, starting here only second.
          <Empty icon={Rss} title={t("welcomeTitle")} text={t("welcomeBody")}>
            <div className="w-full max-w-sm text-center">
              <EmailLinkForm id="welcome-email" />
            </div>
            <p className="pt-4 text-sm text-muted-foreground">{t("welcomeWithoutAccount")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={onAddFeed}>
                {t("addFeed")}
              </Button>
              <Button variant="outline" onClick={onImport}>
                {t("welcomeImport")}
              </Button>
            </div>
          </Empty>
        ) : noFeeds ? (
          <Empty icon={Rss} title={t("noFeedsTitle")} text={t("noFeedsText")}>
            <Button onClick={onAddFeed}>{t("addFeed")}</Button>
            <Button variant="outline" onClick={onImport}>
              {t("importOpml")}
            </Button>
          </Empty>
        ) : articles.length === 0 && selection.kind === "feed" && isNewsletterFeed(selection.feedUrl) && tab !== "unread" ? (
          // A newsletter feed with nothing in it yet (as on Android): what to do, and Show address for its tag.
          <Empty icon={Mail} title={t("newsletterNoneYet")} text={t("newsletterEmptyBody")}>
            <Button variant="outline" onClick={() => onShowNewsletterAddress?.(selection.feedUrl)}>
              {t("newsletterShowAddress")}
            </Button>
          </Empty>
        ) : articles.length === 0 ? (
          <Empty
            icon={library.articles.length === 0 || tab === "all" ? Newspaper : CheckCheck}
            title={library.articles.length === 0 || tab === "all" ? t("noArticlesTitle") : t("caughtUpTitle")}
            celebrate={library.articles.length > 0 && tab !== "all"}
          >
            {/* Look for new articles (#251), as on Android; not in Read: new ones arrive unread. */}
            {tab === "unread" || library.articles.length === 0 ? (
              <Button variant="outline" onClick={() => void app.refresh()} disabled={refreshing}>
                {t("refresh")}
              </Button>
            ) : null}
          </Empty>
        ) : (
          days.map(([day, list]) => (
            <div key={day}>
              <h2 className="sticky top-0 z-10 bg-background px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">{dayLabel(day)}</h2>
              <ul className="space-y-1">
                {list.map((a) => (
                  <FeedRow
                    key={articleKey(a)}
                    article={a}
                    feed={feeds.get(a.feedUrl)}
                    showFeedName={showFeedName}
                    open={openKey === articleKey(a)}
                    saved={savedKeys.has(articleKey(a))}
                    actions={actions}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
        {more ? <div ref={endOfRows} aria-hidden="true" /> : null}
        {/* Mark all as read under the last article, in Unread and All while something is unread (Android
            has it in its floating toolbar). Outlined: a floating button is for adding, not for clearing everything. */}
        {/* Above All caught up it keeps its place once the last one is scrolled past (hidden, not
            gone), so All caught up doesn't jump up under the reader's scrolling. */}
        {markAllShown || (caughtUpEnd && days.length > 0) ? (
          <div className={cn("flex justify-center pt-4", !markAllShown && "invisible")}>
            <Button variant="outline" onClick={() => onUndo(app.markAllRead())}>
              <CheckCheck />
              {t("markAllRead")}
            </Button>
          </div>
        ) : null}
        {caughtUpEnd && days.length > 0 ? <CaughtUpEnd ref={endRef} height={caughtUpHeight(listHeight, LIST_END_PADDING)} done={caughtUpIn === listId} /> : null}
      </div>
      {shareDialog}
    </section>
  );
}

/**
 * Saved (#119, #147), as on Android: To read or the Archive (the home tabs, #183), then the
 * tab's tags as chips, and the type filter. To read is a list like the feeds; a folder and the
 * Archive are collections, so their items are cards with your note (or first highlight, or the
 * description), the site, tags and highlights.
 */
function SavedArticles({
  openKey,
  onOpen,
  onSettings,
  onSearch,
  onMessage,
  onAdd,
}: {
  openKey: string | null;
  onOpen: (a: Article) => void;
  onSettings: () => void;
  onSearch: () => void;
  onMessage: ListProps["onMessage"];
  onAdd: () => void;
}) {
  const { library, savedFilter: filter, loaded } = useApp();
  const [share, shareDialog] = useShare((text) => onMessage(text));
  // Right-click or press and hold on a saved item (#221, #263, #305), cards and rows alike: Archive
  // (or Back to read) first, as on Android. An unread newsletter has Mark as read before it (no way back).
  const menuOf = (item: Item) => [
    ...(item.unread ? [{ icon: <CircleCheck />, label: t("markRead"), onClick: () => app.markNewsletterRead(item.key) }] : []),
    item.readingList?.state === "archived"
      ? { icon: <ArchiveRestore />, label: t("backToRead"), onClick: () => app.archiveItem(item.key, false) }
      : {
          icon: <Archive />,
          label: t("archive"),
          onClick: () => {
            app.archiveItem(item.key, true);
            onMessage(t("archived"), { label: t("undo"), run: () => app.archiveItem(item.key, false) });
          },
        },
    { icon: <TagIcon />, label: t("tags"), onClick: () => app.openTopics(item.key) },
    { icon: <Share2 />, label: t("share"), onClick: () => share(item.title, item.url, item) },
    // No Remove here: it is in Organise (its trash can), kept rare and deliberate, as on Android.
  ];
  const items = useMemo(() => savedItems(library, filter), [library, filter]);
  // The topics with something in the state shown, and the one chosen (it stays when the state changes).
  const tags = useMemo(() => chipTags(library, filter), [library, filter]);
  const plain = isPlainFilter(filter);
  const newsletterUnread = hasUnreadNewsletter(library);
  const header = useCollapsingHeader();
  const listRef = useRef<HTMLDivElement>(null);
  const listId = JSON.stringify(filter);
  const openIndex = useMemo(() => (openKey === null ? -1 : items.findIndex((i) => itemArticleKey(i) === openKey)), [items, openKey]);
  const { count, more, endOfRows } = useGrowingRows(savedRows, listId, openIndex, items.length, listRef);
  useListPlace(listRef, "saved", listId);
  return (
    <section className="flex h-full min-w-0 flex-col" aria-label={t("saved")}>
      <CollapsingHeader hidden={header.hidden} onShow={header.show}>
      <SearchBar onSettings={onSettings} onSearch={onSearch} onAdd={onAdd} />
      {/* Saved's views, as on Android: To read and All (on a wide window, in the sidebar). */}
      <SavedViewSwitch className="mx-4 mt-1 mb-0 lg:hidden" />
      <TagChips
        icons={topicIcons(library)}
        // Liked is a group like a tag (#206): one at a time, before the tags; Newsletters after it.
        liked={
          showsLiked(library, filter) || showsNewsletters(library, filter) ? (
            <>
              {showsLiked(library, filter) ? (
                <button
                  type="button"
                  aria-pressed={filter.likedOnly}
                  onClick={() => app.showSaved({ ...withoutChips(filter), likedOnly: !filter.likedOnly })}
                  className={cn(
                    "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm",
                    filter.likedOnly ? "border-transparent bg-accent text-accent-foreground" : "hover:bg-muted",
                  )}
                >
                  <Heart className={cn("size-4", filter.likedOnly && "fill-current")} aria-hidden="true" />
                  {t("liked")}
                </button>
              ) : null}
              {showsNewsletters(library, filter) ? (
                <button
                  type="button"
                  aria-pressed={filter.newslettersOnly === true}
                  onClick={() => app.showSaved({ ...withoutChips(filter), newslettersOnly: !filter.newslettersOnly })}
                  className={cn(
                    "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm",
                    filter.newslettersOnly ? "border-transparent bg-accent text-accent-foreground" : "hover:bg-muted",
                  )}
                >
                  <Mail className="size-4" aria-hidden="true" />
                  {t("savedChipInstapaper")}
                  {newsletterUnread ? <NewDot label={t("newslettersUnread")} /> : null}
                </button>
              ) : null}
            </>
          ) : null
        }
        tags={tags}
        selected={filter.tags[0] ?? null}
        onSelect={(tag) => app.showSaved({ ...withoutChips(filter), tags: tag === null ? [] : [tag] })}
      />
      </CollapsingHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6" role="feed" onScroll={header.onScroll} ref={listRef}>
        {!loaded ? (
          <Skeletons />
        ) : items.length === 0 ? (
          <Empty
            icon={filter.tab.kind === "archive" ? Archive : filter.tab.kind === "folder" ? FolderGlyph : BookOpen}
            title={plain && filter.tab.kind === "toread" ? t("nothingToRead") : plain && filter.tab.kind === "archive" ? t("nothingArchived") : t("savedNoneTitle")}
            text={plain && filter.tab.kind === "toread" ? t("savedEmptyBody") : undefined}
          >
            {/* Filtered to nothing: one click back to the whole tab; an empty To read offers Add link. */}
            {!plain ? (
              <Button variant="outline" onClick={() => app.showSaved(withoutChips(filter))}>{t("showAll")}</Button>
            ) : filter.tab.kind === "toread" ? (
              <Button variant="secondary" onClick={app.addLink}>
                <Link2 />
                {t("addLink")}
              </Button>
            ) : null}
          </Empty>
        ) : (
          <>
            {showsNotes(filter.tab) ? (
              // Columns per part of the list: in one set of columns every card would move as more are added.
              cardParts(items, count).map((part, i) => (
                <ul key={i} className="columns-[11rem] gap-2 px-1">
                  {part.map((item) => {
                    const article = itemArticle(item, library);
                    return (
                      <li key={item.key} className="mb-2 break-inside-avoid">
                        {/* Right-click or press and hold (#221, #263): Organise, Share and Remove. */}
                        <WithRowMenu items={menuOf(item)}>
                          <NoteCard rowKey={articleKey(article)} note={noteOf(item)} feed={sourceOf(item, library)} open={openKey === articleKey(article)} onOpen={() => onOpen(article)} link={item.url} />
                        </WithRowMenu>
                      </li>
                    );
                  })}
                </ul>
              ))
            ) : (
              <ul className="space-y-1">
                {items.slice(0, count).map((item) => {
                  const article = itemArticle(item, library);
                  return (
                    <li key={item.key}>
                      <WithRowMenu items={menuOf(item)}>
                        {/* Only an unread newsletter shows a read state: bold, with a dot. */}
                        <Row
                          article={item.unread ? { ...article, read: false } : article}
                          feed={sourceOf(item, library)}
                          open={openKey === articleKey(article)}
                          onOpen={() => onOpen(article)}
                          noReadState={!item.unread}
                        />
                      </WithRowMenu>
                    </li>
                  );
                })}
              </ul>
            )}
            {more ? <div ref={endOfRows} aria-hidden="true" /> : null}
          </>
        )}
        {/* Mark all as read under the last item while an unread newsletter is in the list, as in Feeds and the Inbox. */}
        {items.some((i) => i.unread) ? (
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              onClick={() => {
                const keys = app.markNewslettersRead(items);
                if (keys.length > 0) onMessage(plural("markedRead", keys.length), { label: t("undo"), run: () => app.undoMarkNewslettersRead(keys) });
              }}
            >
              <CheckCheck />
              {t("markAllRead")}
            </Button>
          </div>
        ) : null}
      </div>
      {shareDialog}
    </section>
  );
}

/**
 * The inbox (#246), as on Android: what other Content users shared with you, newest first, like a
 * feed's articles with who sent it in place of the feed. Unread ones are bold with a dot; opening one
 * reads it. Right-click or press and hold: read or unread, Save, Share, Remove from inbox.
 */
function InboxArticles({
  openKey,
  onOpen,
  onMessage,
  onSaved,
  onAdd,
  onSearch,
  onSettings,
}: {
  openKey: string | null;
  onOpen: (a: Article) => void;
  onMessage: ListProps["onMessage"];
  onSaved: ListProps["onSaved"];
  onAdd: () => void;
  onSearch: () => void;
  onSettings: () => void;
}) {
  const { library, settings, loaded } = useApp();
  const items = useMemo(() => inboxItems(library), [library]);
  const [share, shareDialog] = useShare((text) => onMessage(text));
  const listRef = useRef<HTMLDivElement>(null);
  useListPlace(listRef, "inbox", "inbox");
  return (
    <section className="flex h-full min-w-0 flex-col" aria-label={t("inboxTitle")}>
      {/* A place of its own (#246), as on Android: the search bar, then its title. */}
      <SearchBar onSettings={onSettings} onSearch={onSearch} onAdd={onAdd} />
      <div className="flex h-11 shrink-0 items-center border-b pr-2 pl-5">
        <h1 className="min-w-0 flex-1 text-sm font-medium">{t("inboxTitle")}</h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6" role="feed" ref={listRef}>
        {!loaded ? (
          <Skeletons />
        ) : items.length === 0 ? (
          <Empty icon={Bell} title={t("inboxEmptyTitle")} text={t("inboxEmptyBody")} />
        ) : (
          <ul className="space-y-1">
            {items.map((item) => {
              const by = item.sharedBy!;
              const article = { ...itemArticle(item, library), read: by.read === true, publishedAt: by.at ?? null, fetchedAt: by.at ?? 0 };
              const toggle = () => app.markInboxRead(item.key, by.read !== true);
              return (
                <li key={item.key}>
                  <WithRowMenu
                    items={[
                      { icon: by.read ? <Circle /> : <CircleCheck />, label: by.read ? t("markUnread") : t("markRead"), onClick: toggle },
                      // Already in Saved: nothing to save.
                      ...(item.readingList ? [] : [{ icon: <BookOpen />, label: t("save"), onClick: () => saveFromMenu(item.url, item.title, onSaved) }]),
                      { icon: <Share2 />, label: t("share"), onClick: () => share(item.title, item.url, item) },
                      {
                        icon: <Trash2 />,
                        label: t("inboxRemove"),
                        onClick: () => {
                          const before = app.removeFromInbox(item.key);
                          if (before) onMessage(t("inboxRemoved"), { label: t("undo"), run: () => app.restoreInbox(before) });
                        },
                      },
                    ]}
                  >
                    <Row
                      article={article}
                      feed={undefined}
                      source={<Sender by={by} images={settings.showImages} />}
                      open={openKey === articleKey(article)}
                      onOpen={() => {
                        app.markInboxRead(item.key);
                        onOpen(article);
                      }}
                      onToggleRead={toggle}
                    />
                  </WithRowMenu>
                </li>
              );
            })}
          </ul>
        )}
        {/* Mark all as read under the last item, as in Feeds' Unread (2026-11-05): while something is unread. */}
        {items.some((i) => !i.sharedBy?.read) ? (
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              onClick={() => {
                const keys = app.markInboxAllRead();
                if (keys.length > 0) onMessage(plural("markedRead", keys.length), { label: t("undo"), run: () => app.markInboxUnread(keys) });
              }}
            >
              <CheckCheck />
              {t("markAllRead")}
            </Button>
          </div>
        ) : null}
      </div>
      {shareDialog}
    </section>
  );
}

/** Who shared it: their Gravatar picture (else their first letter) and name (else their address). */
function Sender({ by, images }: { by: SharedBy; images: boolean }) {
  const label = sharedByLabel(by);
  return (
    <>
      <Avatar email={by.email} label={label} images={images} className="size-4 text-[0.6rem]" />
      <span className="truncate">{label}</span>
    </>
  );
}

/**
 * The title bar (#189): a search field ("Search articles", or /), which opens Search,
 * then Refresh (feeds, the account and Instapaper; Android pulls the list down), + (Subscribe to feed
 * or Save article, the same in every place) and, on a phone-sized window,
 * Settings (a wide window has it in the sidebar). No ☰: the places are in the navigation bar or
 * the sidebar, the filters in the chips or the sidebar.
 */
function SearchBar({ onSettings, onSearch, onAdd }: { onSettings: () => void; onSearch: () => void; onAdd: () => void }) {
  return (
    <header className="flex shrink-0 items-center gap-1 px-3 pt-3 pb-1">
      {/* An input-style field (shadcn/ui), not Material's round search bar; / is its shortcut. */}
      <button
        type="button"
        onClick={onSearch}
        data-opens-search
        aria-label={t("search")}
        title={t("search") + " (/)"}
        className="mr-1 flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-left text-sm text-muted-foreground shadow-xs transition-colors hover:bg-accent"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{t("searchHint")}</span>
        <kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[11px] sm:inline">/</kbd>
      </button>
        <RefreshButton />
        <Button variant="ghost" size="icon" onClick={onAdd} aria-label={t("addTitle")} title={t("addTitle")}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onSettings} aria-label={t("settings")} title={t("settings")}>
          <SettingsIcon />
        </Button>
    </header>
  );
}

/** Refresh, in the search bar of every place: feeds, the account and Instapaper, as Android's pull to refresh. */
function RefreshButton() {
  const { refreshing } = useApp();
  return (
    <Button variant="ghost" size="icon" onClick={() => void app.refresh()} disabled={refreshing} aria-label={t("refresh")} title={t("refresh") + " (r)"}>
      <RefreshCw className={cn(refreshing && "animate-spin")} />
    </Button>
  );
}

/**
 * The header (search bar, view switch, chips) slides away while scrolling down the list and comes back when
 * scrolling up, as on Android (CollapsingHeader): more room for the articles. Back at the top, or with
 * the keyboard in the header, it shows.
 */
function useCollapsingHeader() {
  const [hidden, setHidden] = useState(false);
  const last = useRef(0);
  // While the header slides, the list's height changes and the browser may move the scroll a little: not the reader's doing.
  const still = useRef(0);
  const set = (value: boolean) => {
    if (value === hidden) return;
    still.current = Date.now() + 300;
    setHidden(value);
  };
  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    const list = e.currentTarget;
    const top = list.scrollTop;
    const by = top - last.current;
    last.current = top;
    if (top > 8 && Date.now() < still.current) return;
    set(headerHidden(hidden, top, by, top + list.clientHeight >= list.scrollHeight - 2));
  };
  return { hidden, onScroll, show: () => setHidden(false) };
}

function CollapsingHeader({ hidden, onShow, children }: { hidden: boolean; onShow: () => void; children: React.ReactNode }) {
  return (
    <div className={cn("grid shrink-0 transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", hidden ? "grid-rows-[0fr]" : "grid-rows-[1fr]")} onFocus={onShow}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

/** Feeds as chips with their icon (a topic's, or those without one), each newsletter feed followed by its senders; none: nothing. */
function feedChipList(
  list: Feed[],
  chosen: string | null,
  onClick: (feed: Feed, on: boolean) => void,
  dotted: (feed: Feed) => boolean = () => false,
  onShowAddress?: (feed: Feed) => void,
  /** What follows a feed's chip: a newsletter feed's senders. */
  trailing: (feed: Feed) => React.ReactNode = () => null,
  /** Whether a feed gets its own chip: a newsletter feed with senders shows only those. */
  shows: (feed: Feed) => boolean = () => true,
): React.ReactNode {
  if (list.length === 0) return null;
  return list.flatMap((f) => [shows(f) ? feedChip(f) : null, <Fragment key={`${f.url} after`}>{trailing(f)}</Fragment>]);
  function feedChip(f: Feed): React.ReactNode {
    const on = f.url === chosen;
    const chip = (
      <FilterChip key={f.url} selected={on} onClick={() => onClick(f, on)}>
        <FeedIcon feed={f} className="size-4" />
        <span className="max-w-48 truncate">{f.title}</span>
        {dotted(f) ? <NewDot label={t("unread")} /> : null}
      </FilterChip>
    );
    // A Newsletters feed: right-click or press and hold for its address, as Android's long press.
    return onShowAddress && isNewsletterFeed(f.url) ? (
      <WithRowMenu key={f.url} items={[{ icon: <Mail />, label: t("newsletterShowAddress"), onClick: () => onShowAddress(f) }]}>
        {chip}
      </WithRowMenu>
    ) : (
      chip
    );
  }
}

/**
 * Drag a sideways row with the mouse or a pen (a finger already scrolls it): handlers for the row.
 * The click that ends a drag is swallowed, so the chip under the pointer isn't chosen.
 */
function useDragScroll() {
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      drag.current = dragStart(e.clientX, e.currentTarget.scrollLeft);
      dragged.current = false;
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      const wasDragging = drag.current.dragging;
      const next = dragMove(drag.current, e.clientX);
      drag.current = next.drag;
      if (next.drag.dragging && !wasDragging) e.currentTarget.setPointerCapture(e.pointerId);
      if (next.scrollLeft !== null) e.currentTarget.scrollLeft = next.scrollLeft;
    },
    onPointerUp: () => {
      dragged.current = drag.current?.dragging ?? false;
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!dragged.current) return;
      dragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
  };
}

/**
 * The chip row under the view switch on a phone-sized window: the groups as chips, one at a time
 * (topics and feeds in Feeds, Liked and topics in Saved). Tapping the chosen chip again lets go, so
 * there is no X (Material 3's filter chips; an X is an input chip's "remove", and Android dropped it
 * in #307). Nothing to show: no row. It scrolls sideways with a finger, a mouse wheel, or by
 * dragging it with the mouse (a drag doesn't click the chip it started on). A wide window has these
 * in the sidebar instead.
 */
function TagChips({
  icons,
  state,
  liked,
  after,
  tags,
  selected,
  onSelect,
  dotted = () => false,
}: {
  /** The topics' icons by name (lower case), the same in Feeds and Saved (#314). */
  icons: Map<string, string>;
  /** The topics with the unread dot (Feeds' All view: something unread in them). */
  dotted?: (tag: string) => boolean;
  /** Chips before the groups, set apart by a divider. */
  state?: React.ReactNode;
  /** Saved's Liked chip (#206), the first group. */
  liked?: React.ReactNode;
  /** Chips after the groups, set apart by a divider (Feeds: the chosen topic's feeds). */
  after?: React.ReactNode;
  tags: string[];
  selected: string | null;
  onSelect: (tag: string | null) => void;
}) {
  const drag = useDragScroll();
  if (!state && !liked && tags.length === 0 && !after) return null;
  return (
    <div
      role="group"
      aria-label={t("filter")}
      className="flex shrink-0 items-center gap-2 overflow-x-auto px-4 pt-1.5 pb-2 [scrollbar-width:none] lg:hidden"
      // A mouse wheel scrolls down: here that moves the chips sideways.
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
      {...drag}
    >
      {state}
      {state && (tags.length > 0 || liked) ? <span className="h-6 w-px shrink-0 bg-border" aria-hidden="true" /> : null}
      {liked}
      {tags.map((tag) => {
        const on = selected !== null && tag.toLowerCase() === selected.toLowerCase();
        return (
          <FilterChip key={tag} selected={on} onClick={() => onSelect(on ? null : tag)}>
            {icons.has(tag.trim().toLowerCase()) ? <FolderIcon name={icons.get(tag.trim().toLowerCase())!} className="size-4" /> : null}
            <span className="max-w-48 truncate">{tag}</span>
            {dotted(tag) ? <NewDot label={t("unread")} /> : null}
          </FilterChip>
        );
      })}
      {after ? (
        <>
          {state || liked || tags.length > 0 ? <span className="h-6 w-px shrink-0 bg-border" aria-hidden="true" /> : null}
          {after}
        </>
      ) : null}
    </div>
  );
}

/**
 * A note card (Noter's cards): the picture on top, the title, for a saved item your note (else the
 * first highlight, quoted, else the description), for a feed article the start of its text, then
 * the site, tags, highlights and a heart when liked. `label` says what kind it is in Search.
 */
/** A card, with a button on hover that opens `link` in a new tab. */
export function NoteCard(props: { /** For j and k, which bring it into view. */ rowKey: string; note: NoteContent; feed: Feed | undefined; open: boolean; onOpen: () => void; label?: string; link?: string | null }) {
  const card = <NoteCardButton {...props} />;
  if (!props.link) return card;
  return (
    <div className="group relative">
      {card}
      <a
        href={props.link}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("openInNewTab")}
        title={t("openInNewTab")}
        className="absolute top-0.5 right-1.5 flex size-8 cursor-pointer items-center justify-center rounded-md border bg-background text-muted-foreground opacity-0 shadow-xs transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [&_svg]:size-4"
      >
        <ExternalLink />
      </a>
    </div>
  );
}

function NoteCardButton({ rowKey, note, feed, open, onOpen, label }: { rowKey: string; note: NoteContent; feed: Feed | undefined; open: boolean; onOpen: () => void; label?: string }) {
  const settings = useSettings();
  const body = note.body;
  // One that doesn't load leaves no gap, and the card's button gets its room again.
  const [broken, setBroken] = useState<string | null>(null);
  const image = settings.showImages && note.imageUrl !== broken ? note.imageUrl : null;
  const highlights = note.highlights;
  return (
    <button
      type="button"
      data-key={rowKey}
      onClick={onOpen}
      aria-current={open ? "true" : undefined}
      className={cn("flex w-full cursor-pointer flex-col overflow-hidden rounded-lg border text-left", open ? "bg-accent" : "bg-background hover:bg-muted")}
    >
      {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-24 w-full bg-muted object-cover" onError={() => setBroken(image)} /> : null}
      <div className="flex flex-col gap-2 px-4 py-3">
        {label ? <span className="text-xs font-medium text-muted-foreground">{label}</span> : null}
        {/* An unread newsletter: bold, with a dot, as unread articles in Feeds and the Inbox. */}
        <h3 dir="auto" className={cn("line-clamp-3 font-serif leading-snug break-words", note.unread ? "font-bold" : "font-medium", !image && "[@media(hover:none)]:pr-12")}>
          {note.unread ? <span role="img" className="mr-2 mb-0.5 inline-block size-2 rounded-full bg-unread align-middle" aria-label={t("unread")} /> : null}
          {note.title}
        </h3>
        {/* The text, kept short: the first highlight, quoted, or the site's description. */}
        {body?.kind === "quote" ? (
          <p className="flex gap-2 text-sm">
            <Quote className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span dir="auto" className="line-clamp-3 min-w-0 flex-1 font-serif break-words">{body.text}</span>
          </p>
        ) : body ? (
          <p dir="auto" className="line-clamp-3 text-start text-sm break-words text-muted-foreground">{body.text}</p>
        ) : null}
        {/* Your note, small: a glimpse, the whole of it is in the article. */}
        {note.note ? (
          <p className="flex gap-1.5 text-xs text-muted-foreground italic" aria-label={`${t("note")}: ${note.note}`}>
            <StickyNote className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            <span dir="auto" className="line-clamp-2 min-w-0 break-words">{note.note}</span>
          </p>
        ) : null}
        {/* The tags as small chips (#208), not as #words. */}
        {note.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {note.tags.map((tag) => (
              <span key={tag} className="max-w-full truncate rounded-md bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex items-center gap-1.5 text-xs">
          <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
            {feed ? <FeedIcon feed={feed} className="size-4" /> : null}
            <span className="truncate">{note.host || feed?.title}</span>
          </span>
          {/* How many highlights (your markings and their notes). */}
          {highlights > 0 ? (
            <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground" aria-label={plural("highlightsCount", highlights)}>
              <Highlighter className="size-3.5" aria-hidden="true" />
              {highlights}
            </span>
          ) : null}
          {note.liked ? <Heart className="size-3.5 shrink-0 fill-current text-primary" aria-label={t("liked")} /> : null}
        </div>
      </div>
    </button>
  );
}

/**
 * One article in a list. `label` says what kind it is (Search: Feed or Saved). With
 * `onToggleRead` (the feed list), a button on hover marks it read or unread, like the swipe on
 * Android (#157).
 */
export function Row({
  article,
  feed,
  open,
  onOpen,
  noReadState,
  label,
  onToggleRead,
  onFeedClick,
  source,
  saved,
}: {
  article: Article;
  feed: Feed | undefined;
  open: boolean;
  onOpen: () => void;
  noReadState?: boolean;
  label?: string;
  onToggleRead?: () => void;
  /** Clicking the feed's name shows only that feed (#185). */
  onFeedClick?: () => void;
  /** Shown where the feed's name goes: who shared it, in the inbox (#246). */
  source?: React.ReactNode;
  /** In Saved: a small Saved label on its top line (Feeds). */
  saved?: boolean;
}) {
  const row = <RowButton article={article} feed={feed} open={open} onOpen={onOpen} noReadState={noReadState} label={label} onFeedClick={onFeedClick} source={source} saved={saved} buttons={!!onToggleRead || !!article.link} />;
  if (!onToggleRead && !article.link) return row;
  const toggle = article.read ? t("markUnread") : t("markRead");
  const hoverButton =
    "flex size-8 cursor-pointer items-center justify-center rounded-md border bg-background text-muted-foreground opacity-0 shadow-xs transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [&_svg]:size-4";
  return (
    <div className="group relative">
      {row}
      <div className="absolute top-0.5 right-1.5 flex gap-1">
        {article.link ? (
          // The article's own page in a new tab, without opening it in the reader.
          <a href={article.link} target="_blank" rel="noopener noreferrer" aria-label={t("openInNewTab")} title={t("openInNewTab")} className={hoverButton}>
            <ExternalLink />
          </a>
        ) : null}
        {onToggleRead ? (
          <button type="button" onClick={onToggleRead} aria-label={toggle} title={toggle + " (m)"} className={hoverButton}>
            {article.read ? <Circle /> : <CircleCheck />}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function RowButton({
  article,
  feed,
  open,
  onOpen,
  noReadState,
  label,
  onFeedClick,
  source,
  saved,
  buttons,
}: {
  article: Article;
  feed: Feed | undefined;
  open: boolean;
  onOpen: () => void;
  noReadState?: boolean;
  label?: string;
  onFeedClick?: () => void;
  source?: React.ReactNode;
  saved?: boolean;
  /** Has its own buttons (open the page, read or unread) in its corner. */
  buttons: boolean;
}) {
  const settings = useSettings();
  const rules = useSenderRules();
  const view = settings.listView;
  const unread = !article.read && !noReadState;
  const text = useMemo(() => snippet(article.html, 160), [article.html]);
  // One that doesn't load leaves no gap, and the row's buttons get their room again.
  const [broken, setBroken] = useState<string | null>(null);
  const image = settings.showImages && view !== "small" && article.imageUrl !== broken ? article.imageUrl : null;
  const hide = () => setBroken(image);
  // A newsletter shows who sent it, with their website's icon.
  const shown = shownSender(rules, feed, article) ?? feed;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-key={articleKey(article)}
      aria-current={open ? "true" : undefined}
      className={cn(
        // Not under the day's heading when j and k scroll to it.
        "flex w-full scroll-mt-9 cursor-pointer gap-3 rounded-lg text-left transition-colors",
        view === "large" ? "flex-col overflow-hidden" : "p-3",
        open ? "bg-accent" : unread || noReadState ? "bg-card hover:bg-muted" : "hover:bg-muted",
      )}
    >
      {view === "large" && image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full bg-muted object-cover" onError={hide} /> : null}
      <div className={cn("min-w-0 flex-1", view === "large" && "px-3 pb-3", view === "large" && !image && "pt-3")}>
        {feed || label || source || saved ? (
          // On a touch screen the row's buttons always show: the name and a label stop before them.
          <div className={cn("mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", !image && "[@media(hover:none)]:pr-24", buttons && !image && "[@media(hover:none)]:min-h-9.5")}>
            {source ? (
              <span className="flex min-w-0 items-center gap-1.5">{source}</span>
            ) : feed && onFeedClick ? (
              // Inside the row's button, so a span that acts as a button (#185).
              <span
                role="button"
                tabIndex={0}
                title={shown?.title}
                onClick={(e) => {
                  e.stopPropagation();
                  onFeedClick();
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  e.stopPropagation();
                  onFeedClick();
                }}
                className="flex min-w-0 items-center gap-1.5 rounded-sm hover:underline"
              >
                <FeedIcon feed={shown} className="size-4" envelopeBadge={hasEnvelopeBadge(feed, shown)} />
                <span className="truncate">{shown?.title}</span>
              </span>
            ) : feed ? (
              <>
                <FeedIcon feed={shown} className="size-4" envelopeBadge={hasEnvelopeBadge(feed, shown)} />
                <span className="truncate">{shown?.title}</span>
              </>
            ) : null}
            {/* In Saved (Feeds): a small label, the same kind as Search's Feed / Saved one, as on Android. */}
            {saved ? (
              <span className="flex shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[0.7rem] text-accent-foreground [&_svg]:size-3">
                <BookOpen aria-hidden="true" />
                {t("savedMark")}
              </span>
            ) : null}
            {label ? <span className="ml-auto shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[0.7rem] text-accent-foreground">{label}</span> : null}
          </div>
        ) : null}
        {/* Without that line the title is what stops before the buttons. */}
        <div className={cn("flex items-start gap-2", buttons && !image && !(feed || label || source || saved) && "[@media(hover:none)]:min-h-9.5 [@media(hover:none)]:pr-24")}>
          {unread ? <span className="mt-2 size-2 shrink-0 rounded-full bg-unread" aria-label={t("unread")} /> : null}
          <h3
            dir="auto"
            className={cn(
              "min-w-0 leading-snug break-words",
              view === "small" ? "line-clamp-2 text-sm" : view === "large" ? "line-clamp-3 text-lg" : "line-clamp-3 text-[0.95rem]",
              unread || noReadState ? "font-semibold" : "text-muted-foreground",
            )}
          >
            {article.title}
          </h3>
        </div>
        {text && view !== "small" ? <p dir="auto" className={cn("mt-1 text-sm wrap-anywhere text-muted-foreground", view === "large" ? "line-clamp-3" : "line-clamp-2")}>{text}</p> : null}
      </div>
      {view === "medium" && image ? (
        <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-18 shrink-0 rounded-lg bg-muted object-cover [@media(hover:none)]:mt-10" onError={hide} />
      ) : null}
    </button>
  );
}

/** The list's padding at the end (`pb-6`), which All caught up leaves out of its height. */
const LIST_END_PADDING = 24;

/**
 * All caught up at the end of Unread with Mark as read on scroll on: the empty page's muted square
 * with ✓✓ and its title, as tall as the list's window. It fades in as it nears the top (the list
 * sets its opacity while scrolling, so scrolling doesn't re-render); once `done` (scrolled all the
 * way), the square turns to the primary colour and the check settles, then the page takes over.
 * shadcn/ui's look: no cookie, no line running round it, no bouncy spring (that is Android's).
 */
function CaughtUpEnd({ ref, height, done }: { ref: React.Ref<HTMLDivElement>; height: number; done: boolean }) {
  return (
    <div ref={ref} className="flex flex-col items-center justify-center gap-3 px-6 text-center" style={{ height, opacity: 0 }}>
      <div
        className={cn(
          "mb-1 flex size-12 items-center justify-center rounded-lg transition-colors duration-200 motion-reduce:transition-none",
          done ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        )}
      >
        <CheckCheck className={cn("size-6", done && "spring-in")} aria-hidden="true" />
      </div>
      <h2 className="text-lg font-semibold">{t("caughtUpTitle")}</h2>
    </div>
  );
}

/** Same layout as the Android app's EmptyState: icon in a circle, title, one sentence, buttons. */
export function Empty({
  icon: Icon,
  title,
  text,
  children,
  celebrate = false,
}: {
  icon: LucideIcon;
  title: string;
  text?: string;
  children?: React.ReactNode;
  /** All caught up springs in, a small reward for marking all as read. */
  celebrate?: boolean;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-3 px-6 py-16 text-center">
      {/* shadcn/ui's empty state: the icon on a small muted square. */}
      <div className={cn("mb-1 flex size-12 items-center justify-center rounded-lg bg-muted text-foreground", celebrate && "spring-in")}>
        <Icon className="size-6" aria-hidden="true" />
      </div>
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      {text ? <p className="text-sm text-muted-foreground">{text}</p> : null}
      <div className="flex flex-wrap justify-center gap-2 pt-2">{children}</div>
    </div>
  );
}

export function Skeletons() {
  return (
    <div className="space-y-2 p-2" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="animate-pulse rounded-lg bg-card p-3">
          <div className="h-3 w-24 rounded bg-muted" />
          <div className="mt-2 h-4 w-11/12 rounded bg-muted" />
          <div className="mt-1.5 h-4 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

/** Articles under their day (local time), newest first. */
function groupByDay(articles: Article[]): [string, Article[]][] {
  const groups = new Map<string, Article[]>();
  for (const a of articles) {
    const d = new Date(sortTime(a));
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const list = groups.get(day);
    if (list) list.push(a);
    else groups.set(day, [a]);
  }
  return [...groups];
}

/** At the top of the list after a refresh: the feeds that failed, those a site blocks on a line of their own with what helps. */
function RefreshFailures({ library, problems }: { library: Library; problems: ReadonlyMap<string, string> }) {
  if (problems.size === 0) return null;
  if (allOffline(library, problems))
    return (
      <div className="px-2 pt-2 pb-2">
        <Alert tone="warning">{t("syncOffline")}</Alert>
      </div>
    );
  const { blocked, failed } = refreshFailures(library, problems, extensionPresent());
  return (
    <div className="space-y-2 px-2 pt-2 pb-2 empty:hidden">
      {failed.length > 0 ? <Alert tone="warning">{plural("feedsFailed", failed.length).replace("{names}", () => someNames(failed))}</Alert> : null}
      {blocked.length > 0 ? <Alert tone="warning">{plural("feedsBlocked", blocked.length).replace("{names}", () => someNames(blocked))}</Alert> : null}
    </div>
  );
}
