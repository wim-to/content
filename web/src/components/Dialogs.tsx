import { extensionPresent } from "@/lib/extension";
import { Smartphone, ArrowLeft, Bell, BookmarkPlus, BookOpenText, Check, CheckCheck, ChevronDown, ChevronRight, Copy, Download, FileText, Globe, Image as ImageIcon, ListChecks, Share2, BookOpen, Mail, Palette, Plus, RefreshCw, Rows3, Rss, SunMoon, Tag as TagIcon, Trash2, Upload, UserRound } from "lucide-react";
import { ConfirmRemove, RemoveButton } from "./ConfirmRemove";
import { HiddenWordsRow } from "./HiddenWords";
import { insertedBefore, topicNameTaken } from "@/lib/topics";
import { CHIP_TYPE, EditChips, TopicChips, chip, chipOn } from "./TopicChips";
import { useEffect, useMemo, useRef, useState } from "react";
import { gravatarUrl } from "@/lib/account";
import { app, useApp, type ListView, type Theme } from "@/lib/app";
import { formatDate, formatRelative, plural, t, type Key } from "@/lib/i18n";
import { searchIcons } from "@/lib/icons";
import type { Feed, Folder } from "@/lib/library";
import { FeedIcon } from "./FeedIcon";
import { FolderIcon, SymbolSvg } from "./FolderIcon";
import { useIcons } from "./useIcons";
import { Button } from "./ui/button";
import { cn } from "./ui/cn";
import { radioKeys } from "./ui/focus";
import { Dialog } from "./ui/dialog";
import { Input, Label } from "./ui/input";
import { Segmented } from "./ui/segmented";
import { ReaderStyleControls } from "./ReaderStyleControls";
import { InstapaperSettings } from "./ServiceSettings";
import { chosenTag, forTag, isNewsletterFeed, newsletterActivity, NO_TAG, oldAddressUntil, tagHashes, withRenewed, type NewsletterAddress } from "@/lib/newsletterAddresses";
import { allSenders, decodeSenders, renamedSender, ruleOf, senderCadence, senderFeed, senderList, type NewsletterSender } from "@/lib/newsletterSenders";
import { feedsOfKind, withKindOrder, type FeedKind } from "@/lib/feedKinds";
import { SwitchRow } from "./ui/switch";
import { Alert } from "./ui/alert";
import { Group, GroupBody, GroupLink, GroupRow } from "./ui/group";
import { pushSupported } from "@/lib/notifications";

import type { ReactNode } from "react";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/**
 * Add feed, opened with a new key each time (App), so the address starts empty. Then its topic as
 * chips (No topic, then every topic with its icon), with Edit topics at the end (Manage topics as a
 * page of this dialog, with a back arrow), as on Android.
 */
export function AddFeedDialog({ open, onOpenChange, folderId, onAdded, onMessage }: Props & { folderId: string | null; onAdded: (url: string, waiting: boolean) => void; onMessage: (text: string) => void }) {
  const { library } = useApp();
  const [input, setInput] = useState("");
  const [topicId, setTopicId] = useState<string | null>(folderId);
  const chosen = topicId && library.folders.some((f) => f.id === topicId) ? topicId : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Closed while a feed is still being added: its answer must not close what was opened since.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const add = async () => {
    // Enter again while it is being added.
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await app.addFeed(input, chosen);
    if (typeof result === "string") {
      // Closed while it looked: the problem comes as a message instead, as on Android.
      if (!alive.current) return onMessage(t(addError(result)));
      setBusy(false);
      setError(t(addError(result)));
      return;
    }
    const waiting = alive.current;
    if (waiting) onOpenChange(false);
    onAdded(result.added, waiting);
    onMessage(t("feedAdded").replace("{name}", () => result.title));
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("addFeed")}
      description={t("addFeedHint")}
      closeLabel={t("close")}
      cancel={t("cancel")}
      footer={
        <>
          <Button onClick={() => void add()} disabled={busy || !input.trim()}>
            {busy ? t("adding") : t("add")}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="example.com" inputMode="url" aria-label={t("address")} />
        {error ? <p className="mt-2 text-sm text-destructive" role="alert">{error}</p> : null}
      </form>
      <section className="mt-5 space-y-2">
        <h3 className="text-sm font-semibold">{t("topic")}</h3>
        <TopicChips
          topics={library.folders}
          selected={(topic) => chosen === topic.id}
          // One topic: clicking the chosen one again is No topic.
          onToggle={(topic) => setTopicId(chosen === topic.id ? null : topic.id)}
          onCreated={(id) => setTopicId(id)}
          disabled={busy}
          leading={
            <button type="button" aria-pressed={chosen === null} disabled={busy} onClick={() => setTopicId(null)} className={cn(chip, chosen === null ? chipOn : "hover:bg-muted")}>
              {t("noFolder")}
            </button>
          }
        />
      </section>
    </Dialog>
  );
}

const addErrors: Record<string, Key> = {
  already: "errorAlready",
  invalid: "errorInvalid",
  none: "errorNoFeed",
  offline: "errorOffline",
  notFound: "errorNotFound",
  server: "errorServer",
  tooLarge: "errorTooLarge",
  blocked: "errorBlocked",
  busy: "errorServer",
};

/** What to say; "install the extension" only where it isn't. */
const addError = (result: string): Key => addErrors[result === "blocked" && extensionPresent() ? "server" : result];

/** Downloads the feed list as an OPML file. */
function exportOpml() {
  const blob = new Blob([app.exportOpml()], { type: "text/x-opml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "content-feeds.opml";
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * Manage feeds, as on Android's sheet: the feeds as chips, grouped by topic (in the topics' order,
 * then No topic). Drag a chip (or focus it and press ← →) to reorder it within its topic; click it
 * to edit it (name, topic, Remove). A feed that fails to download has its name in red. Add feed at
 * the end (over this dialog). Every change is stored at once, so it has **Done**.
 */
/** A topic's feeds (null: No topic, with those of a topic that is gone). */
function inTopic(feeds: Feed[], folders: Folder[], topicId: string | null): Feed[] {
  return feeds.filter((f) => (topicId === null ? f.folderId === null || !folders.some((x) => x.id === f.folderId) : f.folderId === topicId));
}

export function ManageFeedsDialog({ open, onOpenChange, onAddFeed, children }: Props & { onAddFeed: () => void; children?: ReactNode }) {
  const { library, problems } = useApp();
  const [editing, setEditing] = useState<Feed | null>(null);
  // RSS feeds only: newsletter feeds come and go with their tags (NewsletterDialog).
  const shown = useMemo(() => feedsOfKind(library.feeds, "rss"), [library]);
  const groups = useMemo(() => {
    // Every topic, so a feed can be dragged into an empty one; none at all without feeds.
    if (shown.length === 0) return [];
    return [...library.folders.map((topic) => [topic, inTopic(shown, library.folders, topic.id)] as const), [null, inTopic(shown, library.folders, null)] as const];
  }, [library, shown]);
  // The topic's whole order, the other kind's feeds in their places.
  const fullOrder = (topicId: string | null, urls: string[], moved?: string) =>
    withKindOrder(
      inTopic(library.feeds, library.folders, topicId)
        .map((f) => f.url)
        .filter((u) => u !== moved),
      urls,
    );
  // A feed dragged from another topic into `topicId`, before the feed `before` (null: at the end).
  const dropInto = (topicId: string | null, feeds: Feed[], url: string, before: string | null) =>
    app.moveFeedInto(url, topicId, fullOrder(topicId, insertedBefore(feeds.map((f) => f.url), url, before), url));
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("rssFeeds")} closeLabel={t("close")} done={t("done")}>
      <p className="pb-3 text-sm text-muted-foreground">{t(shown.length > 0 ? "manageFeedsHint" : "manageFeedsNone")}</p>
      <div className="space-y-4">
        {groups.map(([topic, feeds]) => (
          <section
            key={topic?.id ?? ""}
            className="space-y-2"
            // A feed of another topic dropped here (not on a chip): at the end of this topic.
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const url = e.dataTransfer.getData(CHIP_TYPE);
              if (url && !feeds.some((f) => f.url === url)) dropInto(topic?.id ?? null, feeds as Feed[], url, null);
            }}
          >
            <h3 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              {topic ? <FolderIcon name={topic.icon} className="size-4 shrink-0" /> : null}
              <span className="min-w-0 wrap-anywhere">{topic?.title ?? t("noFolder")}</span>
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {feeds.length === 0 ? (
                <span className="inline-flex h-8 items-center rounded-lg border border-dashed px-3 text-sm text-muted-foreground">{t("manageFeedsDropHere")}</span>
              ) : (
                <EditChips
                  items={feeds as Feed[]}
                  id={(f) => f.url}
                  label={(f) => f.title}
                  icon={(f) => <FeedIcon feed={f} className="size-4" />}
                  onReorder={(urls) => app.reorderFeedsIn(topic?.id ?? null, fullOrder(topic?.id ?? null, urls))}
                  onDropFrom={(url, before) => dropInto(topic?.id ?? null, feeds as Feed[], url, before)}
                  onEdit={setEditing}
                  editLabel={t("editFeed")}
                  error={(f) => problems.has(f.url)}
                />
              )}
            </div>
          </section>
        ))}
        <Button variant="secondary" onClick={onAddFeed}>
          <Plus />
          {t("addFeed")}
        </Button>
      </div>
      {editing ? <EditFeedDialog key={editing.url} feed={editing} onClose={() => setEditing(null)} /> : null}
      {/* Add feed, as a page of this dialog. */}
      {children}
    </Dialog>
  );
}

/**
 * Edit a feed, as on Android's sheet: its name (empty brings back the feed's own), why it fails if
 * it does, its topic as chips (No topic, then every topic, Edit topics), Remove (asks first) and Save.
 */
function EditFeedDialog({ feed, onClose }: { feed: Feed; onClose: () => void }) {
  const { library, problems } = useApp();
  const [title, setTitle] = useState(feed.title);
  const [topicId, setTopicId] = useState<string | null>(feed.folderId);
  const chosen = topicId && library.folders.some((f) => f.id === topicId) ? topicId : null;
  const [confirming, setConfirming] = useState(false);
  const save = () => {
    if (title.trim() !== feed.title) app.renameFeed(feed.url, title);
    if (chosen !== feed.folderId) app.moveFeed(feed.url, chosen);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("editFeed")}
      description={feed.url}
      closeLabel={t("close")}
      cancel={t("cancel")}
      // Remove as a trash can at the top right, away from Cancel and Save; it asks first.
      headerAction={<RemoveButton onClick={() => setConfirming(true)} />}
      footer={<Button onClick={save}>{t("save")}</Button>}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="feed-title">{t("name")}</Label>
          <Input id="feed-title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
          <p className="text-xs text-muted-foreground">{t("nameHint")}</p>
        </div>
        {problems.has(feed.url) ? <p className="text-sm text-destructive">{t("feedFailing")}</p> : null}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t("topic")}</h3>
          <TopicChips
            topics={library.folders}
            selected={(topic) => chosen === topic.id}
            // One topic: clicking the chosen one again is No topic.
            onToggle={(topic) => setTopicId(chosen === topic.id ? null : topic.id)}
            onCreated={(id) => setTopicId(id)}
            leading={
              <button type="button" aria-pressed={chosen === null} onClick={() => setTopicId(null)} className={cn(chip, chosen === null ? chipOn : "hover:bg-muted")}>
                {t("noFolder")}
              </button>
            }
          />
        </section>
      </div>
      <ConfirmRemove
        open={confirming}
        title={t("removeFeedTitle")}
        body={t("removeFeedBody").replace("{name}", () => feed.title)}
        onConfirm={() => {
          app.removeFeed(feed.url);
          onClose();
        }}
        onClose={() => setConfirming(false)}
      />
    </Dialog>
  );
}

/** A heading in the Add dialog: its destination's icon and name. */
function heading(Icon: typeof Rss, title: string) {
  return (
    <h3 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {title}
    </h3>
  );
}

/** One choice in a dialog: its icon, what it does, and a line on it. */
function choice(Icon: typeof Rss, title: string, body: string, onClick: () => void) {
  return (
    <button type="button" onClick={onClick} className="flex w-full cursor-pointer items-center gap-4 rounded-lg border bg-card p-4 text-left shadow-xs transition-colors hover:bg-accent">
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

/**
 * The search bar's +, the same in Feed, Saved and the Inbox, as on Android: first what to add,
 * under two headings with their destination's icon (2026-11-11). Add feed: RSS feed opens Add feed,
 * Newsletter feed a page of this dialog with every tag's email address (NewsletterDialog). Save article: Save article opens the save sheet. Both then ask
 * for the address.
 */
export function AddChoiceDialog({ open, onOpenChange, onFeed, onArticle, onSignIn }: Props & { onFeed: () => void; onArticle: () => void; onSignIn: () => void }) {
  const [newsletter, setNewsletter] = useState(false);
  // However it closes, it opens again at the three choices.
  const leave = (then: () => void) => () => {
    setNewsletter(false);
    then();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setNewsletter(false);
        onOpenChange(o);
      }}
      title={t("addTitle")}
      closeLabel={t("close")}
      cancel={t("cancel")}
    >
      <div className="space-y-5">
        <section className="space-y-2">
          {heading(Rss, t("addFeed"))}
          {choice(Rss, t("addChoiceFeed"), t("addChoiceFeedBody"), leave(onFeed))}
          {choice(Mail, t("addChoiceNewsletter"), t("addChoiceNewsletterBody"), () => setNewsletter(true))}
        </section>
        <section className="space-y-2">
          {heading(BookOpen, t("addChoiceArticle"))}
          {choice(BookmarkPlus, t("addChoiceArticle"), t("addChoiceArticleBody"), leave(onArticle))}
        </section>
      </div>
      <NewsletterDialog open={newsletter} onOpenChange={setNewsletter} onSignIn={leave(onSignIn)} />
    </Dialog>
  );
}

/**
 * Newsletter feeds, from + › Newsletter feed and from Settings (2026-11-12), as on Android: every tag
 * has an email address, and so does No tag (newsletterAddresses.ts); newsletters sent to one arrive
 * in that tag's Newsletters feed. Each tag in its order, then No tag, with its address and Copy; New
 * tag makes another tag, with its own address. Without a Content account, Sign in first. Nothing to
 * make, name or remove: an address comes and goes with its tag.
 */
export function NewsletterDialog({ open, onOpenChange, onSignIn, initialTag = null }: { open: boolean; onOpenChange: (open: boolean) => void; onSignIn: () => void; initialTag?: string | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("newsletters")} closeLabel={t("close")} backLabel={t("back")} done={t("done")}>
      {open ? <TagAddresses onSignIn={onSignIn} initialTag={initialTag} /> : null}
    </Dialog>
  );
}

/**
 * Newsletter feed (2026-11-13, as on Android): pick a tag with the tag chips (No tag first, Edit
 * tags after them), and the dialog shows that tag's one address, large, with Copy address and Share
 * (where the browser can share), and what its Newsletters feed has received so far.
 */
function TagAddresses({ onSignIn, initialTag }: { onSignIn: () => void; initialTag: string | null }) {
  const { account, library } = useApp();
  // Not loaded yet (undefined); then the addresses, or null when they couldn't be read.
  const [addresses, setAddresses] = useState<NewsletterAddress[] | null | undefined>(undefined);
  const [tries, setTries] = useState(0);
  const [hashes, setHashes] = useState<Map<string, string>>(new Map());
  // The tag picked (its id, or NO_TAG); null: none yet, so the first tag.
  const [picked, setPicked] = useState<string | null>(initialTag);
  const signedIn = !!account;
  // A new tag gets its address as soon as it is there.
  const tagIds = library.folders.map((f) => f.id).join("\u0000");
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void Promise.all([app.newsletterAddresses(), tagHashes(app.get().library.folders)]).then(([list, h]) => {
      if (!live) return;
      setAddresses(list);
      setHashes(h);
    });
    return () => {
      live = false;
    };
  }, [signedIn, tagIds, tries]);
  if (!signedIn) {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <Mail className="size-8 text-muted-foreground" aria-hidden />
        <h3 className="font-medium">{t("newsletters")}</h3>
        <p className="text-sm text-muted-foreground">{t("newsletterOwnSignInFirst")}</p>
        <Button onClick={onSignIn}>{t("newsletterOwnSignIn")}</Button>
      </div>
    );
  }
  const chosen = chosenTag(library.folders, picked);
  const tagName = library.folders.find((f) => f.id === chosen)?.title ?? t("noFolder");
  const address = addresses ? forTag(addresses, hashes, chosen) : undefined;
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("topic")}</h3>
        <TopicChips
          topics={library.folders}
          selected={(topic) => chosen === topic.id}
          onToggle={(topic) => setPicked(topic.id)}
          onCreated={(id) => setPicked(id)}
          leading={
            <button type="button" aria-pressed={chosen === null} onClick={() => setPicked(NO_TAG)} className={cn(chip, chosen === null ? chipOn : "hover:bg-muted")}>
              {t("noFolder")}
            </button>
          }
        />
      </section>
      <section className="space-y-3 rounded-lg border p-4" aria-live="polite">
        <p className="text-xs text-muted-foreground">{t("newsletterAddressFor").replace("{name}", () => tagName)}</p>
        <p className="text-sm text-muted-foreground">{chosen === null ? t("newsletterAddressNoTag") : t("newsletterAddressExplained").replace("{name}", () => tagName)}</p>
        {addresses === undefined ? (
          <p className="text-sm text-muted-foreground">…</p>
        ) : addresses === null ? (
          <div className="space-y-2">
            <p className="text-sm">{t("newsletterOwnOffline")}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAddresses(undefined);
                setTries(tries + 1);
              }}
            >
              {t("retry")}
            </Button>
          </div>
        ) : !address ? (
          <p className="text-sm">{t("newsletterOwnPending")}</p>
        ) : (
          <AddressActions key={address.address} address={address} onRenewed={(renewed) => setAddresses((list) => (list ? withRenewed(list, renewed) : list))} />
        )}
      </section>
      {address ? <SenderSection feedUrl={address.feedUrl} /> : null}
      <SetupHelp />
    </div>
  );
}

/** How to use an address (as on Android): signing up for a new newsletter, moving one you already get, forwarding from your own mailbox. */
function SetupHelp() {
  const parts = [
    ["newsletterHelpNewTitle", "newsletterHelpNewBody"],
    ["newsletterHelpMoveTitle", "newsletterHelpMoveBody"],
    ["newsletterHelpForwardTitle", "newsletterHelpForwardBody"],
  ] as const;
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{t("newsletterHelpTitle")}</h3>
      {parts.map(([title, body]) => (
        <div key={title} className="space-y-0.5">
          <p className="text-sm font-medium">{t(title)}</p>
          <p className="text-sm text-muted-foreground">{t(body)}</p>
        </div>
      ))}
    </section>
  );
}

/** Senders, under the address (as on Android): each sender of the tag's feed, click for its page. */
function SenderSection({ feedUrl }: { feedUrl: string }) {
  const { library, settings } = useApp();
  const rules = useMemo(() => decodeSenders(settings.newsletterSenders), [settings.newsletterSenders]);
  const senders = useMemo(() => senderList(rules, library.articles, feedUrl), [rules, library.articles, feedUrl]);
  const [open, setOpen] = useState<string | null>(null);
  if (senders.length === 0) return null;
  const sender = senders.find((s) => s.key === open);
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{t("newsletterSenders")}</h3>
      <p className="text-sm text-muted-foreground">{t("newsletterSendersExplained")}</p>
      <ul className="divide-y rounded-lg border">
        {senders.map((s) => {
          const shown = senderFeed(s, undefined);
          const count = plural("newsletterCount", s.count);
          return (
            <li key={s.key}>
              <button type="button" onClick={() => setOpen(s.key)} className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                <FeedIcon feed={shown} className="size-5" envelopeBadge={!isNewsletterFeed(shown.url)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{s.name}</span>
                  <span className="block text-xs text-muted-foreground">{count}</span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      {sender ? (
        <SenderDialog
          key={sender.key}
          sender={sender}
          givenName={ruleOf(rules, sender.key)?.name ?? null}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

/** The sender page opened from a sender chip's menu, a newsletter's menu or the reader's sender line (app.openSenderPage), as on Android. */
export function SenderPageDialog() {
  const { senderPage, settings, library } = useApp();
  const rules = useMemo(() => decodeSenders(settings.newsletterSenders), [settings.newsletterSenders]);
  const senders = useMemo(() => (senderPage ? senderList(rules, library.articles, senderPage.feedUrl) : []), [rules, library.articles, senderPage]);
  const sender = senders.find((s) => s.key === senderPage?.key);
  if (!sender || !senderPage) return null;
  return <SenderDialog key={sender.key} sender={sender} givenName={ruleOf(rules, sender.key)?.name ?? null} onClose={() => app.openSenderPage(null)} />;
}

/** "Newest yesterday · About weekly · 2 unread": when the newest came, how often they come (left out under 3 issues) and how many are unread. */
function senderFacts(sender: NewsletterSender): string {
  const cadence = senderCadence(sender.times);
  const cadenceKeys = { daily: "newsletterCadenceDaily", weekly: "newsletterCadenceWeekly", twoWeeks: "newsletterCadenceTwoWeeks", monthly: "newsletterCadenceMonthly", nowAndThen: "newsletterCadenceNowAndThen" } as const;
  const cadenceText = cadence === null ? null : t(cadenceKeys[cadence]);
  const unread = sender.unread === 0 ? t("newsletterSenderAllRead") : plural("unreadCount", sender.unread);
  return [t("newsletterSenderNewest").replace("{when}", () => formatRelative(sender.newestAt)), cadenceText, unread].filter((part) => part !== null).join(" · ");
}

/** One sender's page: facts on it with Open newest, its name, and Unsubscribe. */
function SenderDialog({ sender, givenName, onClose }: { sender: NewsletterSender; givenName: string | null; onClose: () => void }) {
  const [name, setName] = useState(givenName ?? "");
  // What it opened with or saved last: another device may have given it another name since, which stays.
  const [before, setBefore] = useState(name);
  const newestKey = sender.newestKey;
  const save = () => {
    if (name.trim() === before) return;
    app.editSenders((rules) => renamedSender(rules, sender.key, name));
    setBefore(name.trim());
  };
  const close = (open: boolean) => {
    if (open) return;
    save();
    onClose();
  };
  return (
    <Dialog open onOpenChange={close} title={sender.name} closeLabel={t("close")} backLabel={t("back")} done={t("done")}>
      <div className="space-y-5">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{senderFacts(sender)}</p>
          {newestKey ? (
            // shadcn's link button: text with an underline on hover.
            <button
              type="button"
              className="cursor-pointer rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onClick={() => {
                save();
                app.requestOpen(newestKey);
                onClose();
              }}
            >
              {t("newsletterSenderOpenNewest")}
            </button>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sender-name">{t("name")}</Label>
          <Input id="sender-name" value={name} placeholder={sender.members[0].name} onChange={(e) => setName(e.target.value)} onBlur={save} />
          <p className="text-xs text-muted-foreground">{t("newsletterSenderNameHint")}</p>
        </div>
        <div className="space-y-1.5">
          <Button variant="outline" onClick={() => void app.unsubscribeSender(sender)}>
            {t("newsletterUnsubscribe")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("newsletterUnsubscribeHint")}</p>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * One address, large, with Copy address (Copied, with a check, once clicked) and Share, then what it
 * has received; and, quietly, Get a new address (2026-11-15, as on Android) for an address that
 * gets spam: asked first, and the old one shows under it while it still takes mail.
 */
function AddressActions({ address, onRenewed }: { address: NewsletterAddress; onRenewed: (renewed: NewsletterAddress) => void }) {
  const { library } = useApp();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [now] = useState(() => Date.now());
  const oldUntil = oldAddressUntil(address, now);
  const renew = async () => {
    setConfirming(false);
    setRenewing(true);
    const renewed = await app.renewNewsletterAddress(address.code);
    setRenewing(false);
    if (renewed) onRenewed(renewed);
  };
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const received = newsletterActivity(library.articles, address.feedUrl);
  const status =
    received.newestAt === null
      ? t("newsletterNoneYet")
      : `${plural("newsletterCount", received.count)} · ${capitalize(formatRelative(received.newestAt))}`;
  return (
    <>
      <p className="break-all text-lg font-medium select-all">{address.address}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() =>
            void navigator.clipboard
              ?.writeText(address.address)
              .then(() => setCopied(true))
              .catch(() => undefined)
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? t("newsletterCopied") : t("newsletterOwnCopy")}
        </Button>
        {canShare ? (
          <Button variant="outline" onClick={() => void navigator.share({ text: address.address }).catch(() => undefined)}>
            <Share2 />
            {t("share")}
          </Button>
        ) : null}
      </div>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Mail className="size-4" aria-hidden />
        {status}
      </p>
      {oldUntil !== null ? <p className="text-sm text-muted-foreground">{t("newsletterOldAddressUntil").replace("{date}", () => formatDate(oldUntil))}</p> : null}
      <Button variant="ghost" size="sm" className="-ml-3 text-muted-foreground" disabled={renewing} onClick={() => setConfirming(true)}>
        <RefreshCw />
        {t("newsletterNewAddress")}
      </Button>
      <Dialog
        popup
        open={confirming}
        onOpenChange={(o) => !o && setConfirming(false)}
        title={t("newsletterNewAddressTitle")}
        closeLabel={t("close")}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => void renew()}>{t("newsletterNewAddressConfirm")}</Button>
          </>
        }
      >
        <p className="text-sm">{t("newsletterNewAddressBody")}</p>
      </Dialog>
    </>
  );
}

const capitalize = (text: string): string => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function FolderDialog({
  folder,
  onClose,
  onCreated,
  onRenamed,
  onRemoved,
}: {
  folder: Folder | "new" | null;
  onClose: () => void;
  onCreated?: (id: string) => void;
  /** An existing topic saved with this name (#314: the Organise sheet's choice follows). */
  onRenamed?: (from: string, to: string) => void;
  onRemoved?: (title: string) => void;
}) {
  const icons = useIcons();
  const { library } = useApp();
  const [title, setTitle] = useState(folder && folder !== "new" ? folder.title : "");
  const [icon, setIcon] = useState(folder && folder !== "new" ? folder.icon : "folder");
  // Only what is changed here is saved: another device may have changed the other meanwhile.
  const [before] = useState({ title, icon });
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  if (!folder) return null;
  // Another tag's name isn't saved: tags are never merged (2026-11-15).
  const taken = topicNameTaken(library.folders, folder === "new" ? null : folder.id, title);
  const canSave = !!title.trim() && !taken;
  const save = () => {
    if (!canSave) return;
    if (folder === "new") onCreated?.(app.addFolder(title, icon));
    else {
      const renamed = title.trim() !== before.title.trim();
      app.updateFolder(folder.id, renamed ? title : null, icon !== before.icon ? icon : null);
      if (renamed) onRenamed?.(folder.title, title);
    }
    onClose();
  };
  const found = icons ? searchIcons(icons, query) : [];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={folder === "new" ? t("newFolder") : t("editFolder")}
      closeLabel={t("close")}
      cancel={t("cancel")}
      headerAction={folder !== "new" ? <RemoveButton onClick={() => setConfirming(true)} /> : undefined}
      footer={
        <Button onClick={save} disabled={!canSave}>
          {t("save")}
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="folder-title">{t("name")}</Label>
          <Input
            id="folder-title"
            autoFocus
            value={title}
            aria-invalid={taken}
            aria-describedby={taken ? "folder-title-taken" : undefined}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          {taken ? (
            <p id="folder-title-taken" className="text-xs text-destructive">
              {t("topicNameTaken")}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="icon-search">{t("icon")}</Label>
          <Input id="icon-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("searchIcons")} />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(max(2.25rem,10%),1fr))] gap-1 pt-2" role="radiogroup" onKeyDown={radioKeys} aria-label={t("icon")}>
            {found.map((i, at) => (
              <button
                key={i.name}
                type="button"
                role="radio"
                aria-checked={icon === i.name}
                // One stop for Tab, the arrows go along them.
                tabIndex={icon === i.name || (at === 0 && !found.some((f) => f.name === icon)) ? 0 : -1}
                aria-label={i.name}
                title={i.name}
                onClick={() => setIcon(i.name)}
                className={cn("flex aspect-square cursor-pointer items-center justify-center rounded-lg hover:bg-muted", icon === i.name && "bg-primary text-primary-foreground hover:bg-primary")}
              >
                <SymbolSvg icon={i} />
              </button>
            ))}
          </div>
        </div>
      </div>
      {folder && folder !== "new" ? (
        <ConfirmRemove
          open={confirming}
          title={t("removeFolderTitle")}
          body={t("removeFolderBody").replace("{name}", () => folder.title)}
          onConfirm={() => {
            void app.removeFolder(folder.id).then((removed) => removed && onRemoved?.(folder.title));
            onClose();
          }}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </Dialog>
  );
}

/** Settings' pages, one per part of the app (2026-11-11): Feed, Saved, the article, and how everything looks. */
type SettingsPage = "account" | "feed" | "saved" | "reader" | "appearance";

/** Another page of the settings starts at its top, not where the one before was scrolled to. */
function fromTop(page: HTMLElement | null) {
  if (page?.parentElement) page.parentElement.scrollTop = 0;
}

/**
 * Settings, as on Android (2026-11-11): two large buttons side by side for the two kinds of feed,
 * RSS feeds and Newsletter feeds (Manage feeds with that kind), and a wide one under them for
 * Manage tags (dialogs of their own, so they open from other places too); then one row per page
 * (Account, Feed, Saved, Article view, Appearance) in one group (ui/group.tsx), each with its icon,
 * what it holds and a chevron. A page opens in the same dialog, with ← Settings to go back.
 */
export function SettingsDialog({
  open,
  onOpenChange,
  onImport,
  onManageFeeds,
  onManageTopics,
  children,
}: Props & { onImport: () => void; onManageFeeds: (kind: FeedKind) => void; onManageTopics: () => void; children?: ReactNode }) {
  const { settings, library, account, instapaper } = useApp();
  // App opens it with a new key each time, so it starts on the main page.
  const [page, setPage] = useState<SettingsPage | null>(null);
  // Back from a page, the focus is on the row that opened it.
  const [left, setLeft] = useState<SettingsPage | null>(null);
  const goBack = () => {
    setLeft(page);
    setPage(null);
  };
  const titles: Record<SettingsPage, string> = {
    account: t("account"),
    feed: t("feedTab"),
    saved: t("saved"),
    reader: t("articleView"),
    appearance: t("appearance"),
  };
  const themeNames: Record<Theme, string> = { system: t("themeSystem"), light: t("themeLight"), dark: t("themeDark") };
  const viewNames: Record<ListView, string> = { small: t("listSmall"), medium: t("listMedium"), large: t("listLarge") };
  const rssCount = feedsOfKind(library.feeds, "rss").length;
  const newsletterCount = useMemo(
    () => allSenders(decodeSenders(settings.newsletterSenders), library).length,
    [settings.newsletterSenders, library],
  );
  // Side by side: the icon above the text; wide (Manage tags, under them): the icon before it.
  const big = (Icon: typeof Rss, title: string, detail: string, onClick: () => void, wide = false) => (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex cursor-pointer gap-3 rounded-lg border bg-card p-4 text-left transition-colors hover:bg-accent",
        wide ? "w-full items-center gap-4" : "flex-col items-start",
      )}
    >
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="max-w-full min-w-0 flex-1 wrap-break-word hyphens-auto">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground">{detail}</span>
      </span>
      {wide ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
    </button>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={page ? titles[page] : t("settings")} closeLabel={t("close")} onBack={page ? goBack : undefined} wide>
      {page === null ? (
        <div key="settings" ref={fromTop} className="space-y-4">
          {/* Side by side, or under each other when large text leaves no room for that. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(8.5rem,100%),1fr))] gap-3">
            {big(Rss, t("rssFeeds"), plural("feedsCount", rssCount), () => onManageFeeds("rss"))}
            {big(Mail, t("newsletterFeeds"), plural("newsletterCount", newsletterCount), () => onManageFeeds("newsletter"))}
          </div>
          {big(TagIcon, t("manageTitle"), plural("topicsCount", library.folders.length), onManageTopics, true)}
          <nav aria-label={t("settings")}>
            <Group>
              <GroupLink autoFocus={left === "account"} icon={UserRound} title={titles.account} summary={account?.email ?? t("accountSignedOut")} onClick={() => setPage("account")} />
              <GroupLink autoFocus={left === "feed"} icon={ListChecks} title={titles.feed} onClick={() => setPage("feed")} />
              <GroupLink autoFocus={left === "saved"} icon={BookOpen} title={titles.saved} summary={instapaper ? t("savedSettingsConnected") : undefined} onClick={() => setPage("saved")} />
              <GroupLink autoFocus={left === "reader"} icon={BookOpenText} title={titles.reader} onClick={() => setPage("reader")} />
              <GroupLink
                autoFocus={left === "appearance"}
                icon={Palette}
                title={titles.appearance}
                summary={t("appearanceSummary").replace("{theme}", () => themeNames[settings.theme]).replace("{view}", () => viewNames[settings.listView])}
                onClick={() => setPage("appearance")}
              />
            </Group>
          </nav>
          <p className="px-1 text-xs text-muted-foreground">
            Content ·{" "}
            <a className="inline-block py-1 underline" href="https://github.com/wimvdon/content/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">
              {t("privacy")}
            </a>
          </p>
        </div>
      ) : (
        <div key={page} ref={fromTop} className="space-y-5">
          <Button variant="ghost" size="sm" className="-ml-3" onClick={goBack}>
            <ArrowLeft />
            {t("settings")}
          </Button>
          {page === "account" ? <AccountSection /> : null}
          {page === "feed" ? (
            <>
              {/* What only Feed's articles do (the list view is Appearance's: every list has it). */}
              <Group>
                <SwitchRow icon={CheckCheck} title={t("markReadOnScroll")} checked={settings.markReadOnScroll} onChange={(v) => app.updateSettings({ markReadOnScroll: v })} />
                <HiddenWordsRow />
              </Group>
              {/* Moving to or from another reader: the feeds in and out. */}
              <Group label={t("opmlTitle")}>
                <GroupBody>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={onImport}>
                      <Upload />
                      {t("importOpml")}
                    </Button>
                    <Button variant="outline" onClick={exportOpml} disabled={library.feeds.length === 0}>
                      <Download />
                      {t("exportOpml")}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">{t("opmlHint")}</p>
                </GroupBody>
                {/* How to get the file out of the readers people come from, and Substack, which has no file. */}
                <ImportGuide title={t("importFeedlyTitle")} steps={[t("importFeedlyStep1"), t("importWebStep")]} note={t("importFeedlyNote")} />
                <ImportGuide title={t("importInoreaderTitle")} steps={[t("importInoreaderStep1"), t("importInoreaderStep2"), t("importWebStep")]} />
                <ImportGuide title={t("importSubstackTitle")} steps={[t("substackWebStep1"), t("substackWebStep2")]} />
              </Group>
            </>
          ) : null}
          {/* The service Saved is also kept in. */}
          {page === "saved" ? <InstapaperSettings /> : null}
          {page === "appearance" ? (
            <Group>
              <GroupRow icon={SunMoon} title={t("theme")}>
                <Segmented<Theme>
                  label={t("theme")}
                  value={settings.theme}
                  onChange={(theme) => app.updateSettings({ theme })}
                  options={[
                    { value: "system", label: t("themeSystem") },
                    { value: "light", label: t("themeLight") },
                    { value: "dark", label: t("themeDark") },
                  ]}
                />
              </GroupRow>
              {/* The articles' rows, which Feed, Saved, the Inbox and Search all use. */}
              <GroupRow icon={Rows3} title={t("listView")}>
                <Segmented<ListView>
                  label={t("listView")}
                  value={settings.listView}
                  onChange={(listView) => app.updateSettings({ listView })}
                  options={[
                    { value: "small", label: t("listSmall") },
                    { value: "medium", label: t("listMedium") },
                    { value: "large", label: t("listLarge") },
                  ]}
                />
              </GroupRow>
            </Group>
          ) : null}
          {page === "reader" ? (
            <>
              <Group>
                <SwitchRow icon={Globe} title={t("alwaysWebsite")} summary={t("alwaysWebsiteSummary")} checked={settings.alwaysOpenWebsite} onChange={(v) => app.updateSettings({ alwaysOpenWebsite: v })} />
                <SwitchRow icon={FileText} title={t("fullArticles")} summary={t("fullArticlesSummary")} checked={settings.fullArticles} onChange={(v) => app.updateSettings({ fullArticles: v })} />
                <SwitchRow icon={ImageIcon} title={t("showImages")} summary={t("showImagesSummary")} checked={settings.showImages} onChange={(v) => app.updateSettings({ showImages: v })} />
              </Group>
              <Group label={t("textSettings")}>
                <ReaderStyleControls preview />
              </Group>
            </>
          ) : null}
        </div>
      )}
      {/* Manage feeds and Manage topics, opened from the two buttons: pages of this dialog. */}
      {children}
    </Dialog>
  );
}

/**
 * The Content account (#166, docs/account.md): sign in with an emailed link. Instapaper is only a
 * connected service (#215). Signed in: who (the address with its Gravatar picture and name, #234), how sync is doing,
 * Sync now, Add email address (an account opened with Instapaper), Sign out and Delete synced data.
 */
function AccountSection() {
  const { settings, syncStatus, account } = useApp();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [othersSignedOut, setOthersSignedOut] = useState<boolean | null>(null);
  // The name on the address's Gravatar profile (#234), asked once per address.
  const [name, setName] = useState<{ email: string; name: string } | null>(null);
  const email = account?.email ?? null;
  useEffect(() => {
    if (!email) return;
    let current = true;
    void app.profileName(email).then((found) => current && found !== null && setName({ email, name: found }));
    return () => {
      current = false;
    };
  }, [email]);
  const shownName = name && name.email === email ? name.name : "";
  const statusText =
    syncStatus.kind === "syncing"
      ? t("syncing")
      : syncStatus.kind === "failed"
        ? t(syncProblems[syncStatus.problem])
        : settings.lastSyncedAt
          ? t("lastSynced").replace("{when}", formatRelative(settings.lastSyncedAt))
          : t("notSyncedYet");
  const failed = syncStatus.kind === "failed";
  // Signed out from another device: the way back in is right here.
  const signedOutThere = syncStatus.kind === "failed" && syncStatus.problem === "signedOut";
  return (
    <section className="space-y-5">
      <Group label={t("accountTitle")}>
        {account ? (
          <>
            <GroupBody>
              <div className="flex items-center gap-3">
                {account.email && settings.showImages ? <Gravatar key={account.email} email={account.email} /> : null}
                <div className="min-w-0">
                  {shownName ? <p className="truncate text-sm font-medium">{shownName}</p> : null}
                  <p className={cn("truncate text-sm", shownName ? "text-muted-foreground" : "font-medium")}>{account.email ?? t("accountTitle")}</p>
                  {failed ? null : <p className="text-sm text-muted-foreground">{statusText}</p>}
                </div>
              </div>
              {failed ? <Alert tone="error">{statusText}</Alert> : null}
              {signedOutThere ? <EmailLinkForm /> : null}
              <div className="flex flex-wrap gap-2">
                {!signedOutThere ? (
                  <Button variant="secondary" onClick={() => void app.sync()} disabled={syncStatus.kind === "syncing"}>
                    <RefreshCw />
                    {t("syncNow")}
                  </Button>
                ) : null}
                <Button variant="ghost" onClick={() => void app.signOutAccount()}>
                  {t("accountSignOut")}
                </Button>
                {!signedOutThere ? (
                  <Button variant="ghost" onClick={() => setConfirmOthers(true)}>
                    {t("accountSignOutOthers")}
                  </Button>
                ) : null}
                {signedOutThere ? null : (
                  <Button variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                    {t("deleteAccountData")}
                  </Button>
                )}
              </div>
              {deleteFailed || othersSignedOut === false ? <Alert tone="error">{t("syncOffline")}</Alert> : null}
              {othersSignedOut ? (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("accountOthersSignedOut")}
                </p>
              ) : null}
            </GroupBody>
            <NotificationsSwitch />
            {account.email || signedOutThere ? null : (
              <GroupBody>
                <p className="text-sm font-medium">{t("accountAddEmail")}</p>
                <EmailLinkForm />
              </GroupBody>
            )}
          </>
        ) : (
          <GroupBody>
            <EmailLinkForm />
          </GroupBody>
        )}
      </Group>
      {/* What the account does, or what adding an address does, as footer text under the group. */}
      {account && account.email ? null : <p className="px-1 text-xs text-muted-foreground">{t(account ? "accountAddEmailSummary" : "accountSummary")}</p>}
      {/* The Android app, with the same account (its Account section points here, to content.wim.to). No link until it is in the Play Store. */}
      <Group>
        <GroupRow icon={Smartphone} title={t("androidAppTitle")} summary={t("androidAppSummary")} />
      </Group>
      <Dialog
        popup
        open={confirmOthers}
        onOpenChange={setConfirmOthers}
        title={t("accountSignOutOthers")}
        closeLabel={t("close")}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmOthers(false)}>
              {t("cancel")}
            </Button>
            <Button
              onClick={() => {
                setConfirmOthers(false);
                setOthersSignedOut(null);
                void app.signOutOtherDevices().then(setOthersSignedOut);
              }}
            >
              {t("accountSignOut")}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t("accountSignOutOthersConfirm")}</p>
      </Dialog>
      <Dialog
        popup
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("deleteAccountData")}
        closeLabel={t("close")}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmDelete(false);
                void app.deleteAccountData().then((ok) => setDeleteFailed(!ok));
              }}
            >
              <Trash2 />
              {t("delete")}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t("deleteAccountConfirm")}</p>
      </Dialog>
    </section>
  );
}

const syncProblems: Record<string, Key> = {
  offline: "syncOffline",
  signedOut: "syncSignedOut",
  server: "syncServer",
  unreadableFile: "syncUnreadable",
  notSetUp: "syncNotSetUp",
  storage: "storageFailed",
  tooSoon: "syncServer",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An email address and a button that emails a link to it; then says to open the email. */
export function EmailLinkForm({ id = "account-email" }: { id?: string } = {}) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failed, setFailed] = useState<"tooSoon" | "failed" | null>(null);
  const valid = EMAIL.test(email.trim());
  const send = () => {
    if (!valid || sending) return;
    const to = email.trim();
    setSending(true);
    setFailed(null);
    setSentTo(null);
    void app.sendEmailLink(to).then((result) => {
      setSending(false);
      if (result === "sent") setSentTo(to);
      else setFailed(result);
    });
  };
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="space-y-1">
        <Label htmlFor={id}>{t("accountEmail")}</Label>
        <Input
          id={id}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setFailed(null);
          }}
        />
      </div>
      <Button type="submit" disabled={!valid || sending}>
        {t("accountEmailSend")}
      </Button>
      {sentTo ? <p role="status" className="text-sm wrap-anywhere">{t("accountEmailSent").replace("{email}", () => sentTo)}</p> : null}
      {failed ? (
        <p className="text-sm text-destructive" role="alert">
          {t(failed === "tooSoon" ? "accountEmailTooSoon" : "accountEmailFailed")}
        </p>
      ) : null}
    </form>
  );
}

/** The Gravatar picture of the address, or nothing when it has none. */
function Gravatar({ email }: { email: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let current = true;
    void gravatarUrl(email).then((url) => current && setSrc(url));
    return () => {
      current = false;
    };
  }, [email]);
  if (!src || missing) return null;
  return <img src={src} alt="" className="size-10 shrink-0 rounded-full" onError={() => setMissing(true)} />;
}

/**
 * Notify me when something is shared with me (#235): Web Push in this browser. Hidden where the
 * browser can't; says so when the browser's permission was refused.
 */
function NotificationsSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<"denied" | "unavailable" | "failed" | null>(null);
  useEffect(() => {
    let current = true;
    void app.notificationsOn().then((value) => current && setOn(value));
    return () => {
      current = false;
    };
  }, []);
  if (!pushSupported() || on === null || problem === "unavailable") return null;
  const change = async (value: boolean) => {
    setBusy(true);
    setProblem(null);
    if (value) {
      const result = await app.turnOnNotifications();
      if (result === "on") setOn(true);
      else setProblem(result === "signedOut" ? "failed" : result);
    } else {
      await app.turnOffNotifications();
      setOn(false);
    }
    setBusy(false);
  };
  return (
    <div>
      <SwitchRow icon={Bell} title={t("pushSetting")} summary={t("pushSettingSummary")} checked={on} disabled={busy} onChange={(v) => void change(v)} />
      {problem ? (
        <p className="px-4 pb-3 text-sm text-destructive" role="alert">
          {t(problem === "denied" ? "pushDenied" : "syncServer")}
        </p>
      ) : null}
    </div>
  );
}

/** One reader's way over (Feedly, Inoreader, Substack): a row that opens its numbered steps, as on Android. */
function ImportGuide({ title, steps, note }: { title: string; steps: string[]; note?: string }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium transition-colors hover:bg-accent">
        {title}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-3 px-4 pt-1 pb-4">
        <ol className="space-y-3">
          {steps.map((step, i) => (
            <li key={i} className="flex items-center gap-3 text-sm">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-medium text-foreground" aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0 wrap-anywhere">{step}</span>
            </li>
          ))}
        </ol>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
    </details>
  );
}

