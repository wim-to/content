import { useSyncExternalStore } from "react";
import { t } from "./i18n";
import { codeOfFeed, emailIn, isNewsletterEmail, missingTags, orphans, reconcile, savedInGone, savedLately, savedNewsletters, savedOf, tagHashes, type KeptNewsletter, type NewsletterAddress } from "./newsletterAddresses";
import { instapaperBookmarkId } from "./instapaperLinks";
import { forgetRecipient, rememberRecipient } from "./recipients";
import { notificationsOn, renew as renewNotifications, turnOff as turnOffNotifications, turnOn as turnOnNotifications, type TurnOnResult } from "./notifications";
import { AccountClient, emailLinkToken, finishEmailLink, belongsToAnother, keyRefused, lastAccountOf, LiveUpdates, sendEmailLink, SIGNIN_PATH, switchesAccount, SyncError, type AccountSession, type LastAccount, type EmailLinkProblem, type SyncProblem, whenAllowed } from "./account";
import { feedKey, findFeed } from "./discovery";
import { parseFeed } from "./feedParser";
import {
  authorizeUrl,
  CALLBACK_PATH,
  exchangeCode,
  InstapaperApi,
  newState,
  parseCallback,
  type Session as InstapaperSession,
  instapaperText,
} from "./instapaper";
import { copyHighlights, notCopied, type HighlightLink } from "./highlightCopy";
import { INSTAPAPER_ID, InstapaperSync } from "./instapaperSync";
import { localShared, sameUser, sharedAction, type SharedAction } from "./sharedInstapaper";
import { forgetPlace, progressChanged } from "./readingProgress";
import { addTopic, followTopics, removeTopic, renameTopic, reorderTopics, tagWithFeedTopic, topicNamed, topicsForTags } from "./topics";
import { addHighlight, changeItem, itemOf, joinDuplicateItems, putItem, removeHighlight, renameTag, setHighlightNote, setLiked, type Highlight, type Item } from "./items";
import { readOn } from "./newsletterPages";
import { inboxUnreadKeys, markInboxAllRead, markInboxRead, markInboxUnread, removeFromInbox } from "./inbox";
import { markNewsletterRead, markNewslettersRead, undoMarkNewslettersRead, unreadNewsletterKeys } from "./newsletters";
import { applyChoice, saveNew, undoSave, type SaveChoice, type SaveUndo } from "./saveChoice";
import * as Saved from "./saved";
import { emptyServiceSyncState, importService, OwnNotes, rekeyed, resendText, syncService, ServiceSyncError, type Keeper, type ServiceNotes, type ServiceSyncState } from "./serviceSync";
import type { ServiceImport } from "./serviceImport";
import { allOf, changesBetween, forgetSynced, isEmpty, itemChangesBetween, libraryRevision, loadItemSyncState, loadLibrary, rebase, writeLibrary, type Along } from "./libraryStore";
import { MAX_WAIT_MS, NOTES, notesIn, SharedNotes } from "./sharedNotes";
import { batches, becameOf, syncItems, type ItemChange, type ItemRow, type ItemSyncState } from "./syncRows";
import { takeInShared, type InboxMessage, type Received, type SharedArticle } from "./sharing";
import * as L from "./library";
import { importOpml, parseOpml, writeOpml } from "./opml";
import { describedBy, needsDescription, parsePageInfo } from "./pageInfo";
import { decodeText, fetchViaProxy, FetchError, type FetchProblem } from "./proxy";
import { extensionPresent, fetchViaExtension } from "./extension";
import { resolveText, upgradeText } from "./sharedText";
import { cached, forgetAll as forgetFullArticles, keepOnlyCopy } from "./fullArticleStore";
import { extractArticle } from "./fullArticle";
import { defaultReaderStyle, readerStyleOf, type ReaderStyle } from "./readerStyle";
import { load, remove, save } from "./storage";
import { locked, type TabMessage } from "./tabs";
import * as S from "./sync";
import { hiddenWords, withoutHidden } from "./articleFilter";
import { decodeSenders, encodeSenders, type NewsletterSender, type SenderRule } from "./newsletterSenders";
import { emailIdOf, emailsToTry, unsubscribe, type UnsubscribeAnswer } from "./unsubscribe";
import * as SS from "./syncSettings";
import { shallow } from "./shallow";

/** Everything the web app shows, kept in one place; components subscribe with useApp(). */

export type Theme = "system" | "light" | "dark";

/** How big each article is in the list: title only, with a thumbnail, or a card with a large picture (as on Android). */
export type ListView = "small" | "medium" | "large";

export interface Settings {
  lastSyncedAt: number | null;
  unreadOnly: boolean;
  theme: Theme;
  fullArticles: boolean;
  readerStyle: ReaderStyle;
  markReadOnScroll: boolean;
  /** Show article pictures, thumbnails and embed previews (they load from the sites). */
  showImages: boolean;
  listView: ListView;
  /** Feed articles open on their website (a new tab) instead of in the reader; saved ones still open in the reader. */
  alwaysOpenWebsite: boolean;
  /** Hide feed articles whose title has one of these words (#277), as typed (articleFilter.ts). */
  hiddenWords: string;
  /** Newsletter senders' names, merges and mutes (newsletterSenders.ts encodeSenders); synced. */
  newsletterSenders: string;
  /** Mark incoming newsletters as unread (newsletters.ts), with a dot on Saved and the Newsletters chip while one is; synced, off by default. */
  newsletterUnread: boolean;
  /** What was imported from each service when it was connected (#145), by id. */
  imports: Record<string, ServiceImport>;
  /** The people shared with (#235), most recent first; synced (recipients.ts). */
  recipients: string[];
}

export type SyncStatus = { kind: "idle" } | { kind: "syncing" } | { kind: "failed"; problem: SyncProblem };

export interface State {
  loaded: boolean;
  /** What this browser stored couldn't be read: nothing is shown, written or synced, so nothing gets lost. */
  unreadable: boolean;
  library: L.Library;
  settings: Settings;
  selection: L.Selection;
  /** Articles opened from the Unread list stay in it until the list changes. */
  readThisVisit: Set<string>;
  refreshing: boolean;
  problems: Map<string, FetchError["kind"] | "notAFeed">;
  syncStatus: SyncStatus;
  /** The Instapaper sign-in: in this browser, and in the Content account for its other devices (sharedInstapaper.ts). */
  instapaper: InstapaperSession | null;
  /** The result of coming back from Instapaper's sign-in page, shown once. */
  instapaperNotice: "signedIn" | "failed" | null;
  /** The Content account in this browser (#166): its device key and email address. Kept in this browser only. */
  account: AccountSession | null;
  /** What other Content users just shared (#167), said once. */
  received: Received | null;
  /** The inbox is shown in place of the list (#246). */
  inboxOpen: boolean;
  /** A newsletter sender's page, open over the list or the reader: its feed and its key. */
  senderPage: { feedUrl: string; key: string } | null;
  /** The result of opening an emailed sign-in link, shown once. */
  accountNotice: "signedIn" | "emailAdded" | EmailLinkProblem | null;
  /** A sign-in link was opened that would add this browser's library to an account, or replace it: asked first. */
  signInQuestion: SignInQuestion | null;
  /** Saved's tab, Liked, tags and type (saved.ts), while Saved is shown. */
  savedFilter: Saved.SavedFilter;
  /** The save and Organise sheet while it is open (#143): Add link, just saved, or organising a saved item. */
  sheet: Sheet | null;
  /** Instapaper's sync is running (an import or a sync). */
  instapaperBusy: boolean;
  /** What went wrong at the last sync with Instapaper (instapaperText.ts), or null. "auth" stays after it signed out. */
  instapaperProblem: string | null;
  /** Just connected Instapaper: waits for the user to say whether to import what it has (#251). */
  instapaperImportChoice: boolean;
  /** The highlights Instapaper refused for its limit (#164), by item key: "Not in Instapaper". */
  instapaperNotCopied: Record<string, string[]>;
}

/** email signs in; replaces: whose library this browser holds and would lose ("" when that has no address), null when the library is added to the account. */
export interface SignInQuestion {
  email: string;
  replaces: string | null;
  /** Nothing is here to add or lose: only what the user adds from now on goes to that account. */
  empty: boolean;
}

export type Sheet = { kind: "new" } | { kind: "justSaved" | "topics" | "note"; key: string };

const INSTAPAPER_STATE_KEY = "instapaper-sign-in-state";
/** This browser's copy of what Instapaper had (serviceSync.ts), in IndexedDB. */
const INSTAPAPER_SYNC_KEY = "instapaperSync";
/** The account last signed in to in this browser (account.ts LastAccount); stays after signing out. */
const LAST_ACCOUNT_KEY = "lastAccount";
/** The address the last sign-in link was asked for in this browser. */
const LINK_ASKED_KEY = "signInLinkAsked";
/** What sign-in links gave while their questions wait for an answer: a link only works once. */
const SIGN_IN_WAITING_KEY = "signInWaiting";
type SignIn = { key: string; email: string };
/** What became of the highlights copied to Instapaper (highlightCopy.ts), by item key and highlight id, in IndexedDB. */
const INSTAPAPER_HIGHLIGHTS_KEY = "instapaperHighlights";

/** The sign-in, and everything kept of what was synced with it. */
const INSTAPAPER_KEYS = ["instapaper", INSTAPAPER_SYNC_KEY, INSTAPAPER_HIGHLIGHTS_KEY, "instapaperForget"];
/** Set after disconnecting Instapaper, until what the account knew of it is removed there too. */
const INSTAPAPER_FORGET_KEY = "instapaperForget";

/** Whose Instapaper a sign-in is: a new token for the same user is the same (sameUser). */
const instapaperUserOf = (session: InstapaperSession) => (session.userId != null ? String(session.userId) : `token ${session.token.slice(-6)}`);

export const defaultSettings: Settings = {
  lastSyncedAt: null,
  unreadOnly: true,
  theme: "system",
  fullArticles: true,
  readerStyle: defaultReaderStyle,
  markReadOnScroll: false,
  showImages: true,
  listView: "medium",
  alwaysOpenWebsite: false,
  hiddenWords: "",
  newsletterSenders: "",
  newsletterUnread: false,
  imports: {},
  recipients: [],
};

/** How long a tab waits for the account change another tab announced before it loads again anyway. */
const LEAVING_MS = 10_000;
const PARALLEL = 4;

/** The feed loader takes so many addresses a minute (worker/wrangler.toml): how long to wait when it is full, and how often. */
const BUSY_WAIT_MS = 15_000;
const BUSY_ROUNDS = 40;

const isBusy = (e: unknown) => e instanceof FetchError && e.kind === "busy";
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** `load`, tried again a few times while the feed loader takes no more. */
async function whenFree<T>(load: () => Promise<T>, tries: number): Promise<T> {
  for (; tries > 1; tries--) {
    try {
      return await load();
    } catch (e) {
      if (!isBusy(e)) throw e;
      await wait(BUSY_WAIT_MS);
    }
  }
  return load();
}
/** How long after a failure the newsletter addresses are tried again (unless the tags change). */
const NEWSLETTER_RETRY_MS = 10 * 60 * 1000;

class AppStore {
  private state: State = {
    loaded: false,
    unreadable: false,
    library: L.emptyLibrary(),
    settings: defaultSettings,
    selection: { kind: "all" },
    readThisVisit: new Set(),
    refreshing: false,
    problems: new Map(),
    syncStatus: { kind: "idle" },
    instapaper: null,
    instapaperNotice: null,
    account: null,
    accountNotice: null,
    signInQuestion: null,
    received: null,
    inboxOpen: false,
    senderPage: null,
    savedFilter: Saved.defaultSavedFilter,
    sheet: null,
    instapaperBusy: false,
    instapaperProblem: null,
    instapaperImportChoice: false,
    instapaperNotCopied: {},
  };
  private listeners = new Set<() => void>();
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private syncing: Promise<void> | null = null;
  /** A sync was asked for while one was running: it runs once more afterwards. */
  private syncAgain = false;
  private live: LiveUpdates | null = null;
  /** The stored library, once read (init). */
  private libraryLoaded: Promise<void>;
  private resolveLibrary!: () => void;
  constructor() {
    this.libraryLoaded = new Promise((resolve) => (this.resolveLibrary = resolve));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = () => this.state;

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private started = false;

  async init() {
    if (this.started) return;
    this.started = true;
    let read;
    try {
      // The revision first: a library another tab writes in between is then read again.
      const revision = await libraryRevision();
      read = { revision, all: await Promise.all([loadLibrary(), load<Partial<Settings>>("settings"), load<InstapaperSession>("instapaper"), load<AccountSession>("account"), load<number | null>(LAST_SYNCED_KEY)]) };
    } catch {
      // Going on with an empty library would sync as if everything had been removed.
      this.frozen = true;
      this.set({ loaded: true, unreadable: true });
      return;
    }
    const [library, settings, instapaper, stored, lastSyncedAt] = read.all;
    this.stored = library;
    this.revision = read.revision;
    const account = stored?.key ? { key: stored.key, email: stored.email ?? null } : null;
    // Signed in before this browser remembered whose library it holds: remembered now.
    if (account) void save(LAST_ACCOUNT_KEY, lastAccountOf(account)).catch(() => undefined);
    this.followOtherTabs();
    this.set({ loaded: true, library, settings: settingsOf(settings, lastSyncedAt), instapaper: instapaperOf(instapaper), account });
    // Folders became tags (#187): the library read from this browser moves over once.
    this.updateLibrary((lib) => lib);
    this.resolveLibrary();
    if (location.pathname === CALLBACK_PATH) await this.finishInstapaperSignIn(location.search);
    if (location.pathname === SIGNIN_PATH) await this.finishEmailLink(location.hash);
    else await this.askSignInAgain();
    // A notification's click (#235, public/sw.js): ?open=shared, or a message to an open page.
    if (new URLSearchParams(location.search).get("open") === "shared") {
      history.replaceState(null, "", "/");
      this.showInbox(true);
    }
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
        if ((e.data as { kind?: unknown } | null)?.kind !== "openShared") return;
        this.showInbox(true);
        void this.sync();
      });
      void this.renewNotifications();
    }
    // "Save to Content" from the browser extension (#168): ?save=<address>&title=<title>.
    const toSave = new URLSearchParams(location.search).get("save");
    if (toSave && /^https?:\/\//.test(toSave)) {
      const title = new URLSearchParams(location.search).get("title") ?? "";
      history.replaceState(null, "", "/");
      this.saveArticle(toSave, title.trim() || null);
    }
    this.syncWhileVisible();
    // Fresh articles on every page load (#269), as Android does on start: the refresh syncs first.
    if (this.state.library.feeds.length > 0 || this.accountKey()) await this.refresh(false);
    else if (this.state.instapaper) await this.sync();
  }

  /**
   * Syncs while the page is visible: when it comes back, whenever another device saved (the live
   * connection), and every minute while that connection is down (like Android).
   */
  private syncWhileVisible() {
    const visible = () => document.visibilityState === "visible";
    document.addEventListener("visibilitychange", () => {
      this.updateLive();
      if (visible()) void this.syncIfDue();
    });
    // The live connection only tells of other devices: a sync that failed is tried again also while it is up.
    const waiting = () => !this.live?.connected || (this.state.syncStatus.kind === "failed" && this.state.syncStatus.problem !== "signedOut");
    setInterval(() => visible() && waiting() && void this.syncIfDue(), S.VISIBLE_INTERVAL_MS);
    window.addEventListener("online", () => {
      if (!visible()) return;
      void this.syncIfDue();
      // What couldn't be reached can be now.
      const { problems } = this.state;
      if (problems.size > 0 && Array.from(problems.values()).every((problem) => problem === "offline")) void this.refresh(false);
    });
    this.updateLive();
  }

  /** The live connection runs while the page is visible and an account is signed in. */
  private updateLive() {
    const key = this.accountKey();
    const want = key !== null && document.visibilityState === "visible";
    if (!want) {
      this.live?.stop();
      this.live = null;
      return;
    }
    if (this.live) return;
    this.live = new LiveUpdates(key, (versions) => {
      if (versions.inbox || versions.document !== this.syncedVersion || (versions.items !== null && versions.items !== this.syncedItemsVersion)) this.syncTold();
    });
    this.live.start();
  }

  /**
   * Another device saved: its change comes in at once, but Instapaper waits until the last of them is
   * a while ago. That device tells Instapaper itself, and has the turn until it did.
   */
  private syncTold() {
    void this.sync(false);
    if (!this.state.instapaper) return;
    if (this.toldTimer) clearTimeout(this.toldTimer);
    this.toldTimer = setTimeout(() => void this.sync(), S.OTHERS_INSTAPAPER_DELAY_MS);
  }

  private toldTimer: ReturnType<typeof setTimeout> | null = null;

  /** The account's versions (document and items) this browser last saved or read. */
  private syncedVersion: number | null = null;
  private syncedItemsVersion: number | null = null;

  private accountKey(): string | null {
    return this.state.account?.key ?? null;
  }

  /** Syncs unless the last sync was only seconds ago. */
  syncIfDue(): Promise<void> {
    return S.syncDue(this.state.settings.lastSyncedAt, Date.now()) ? this.sync() : Promise.resolve();
  }

  // Library changes: stored at once, synced a few seconds later.
  // `from` says who changed it: the user, a service (synced on to the account) or the account itself.
  private updateLibrary(change: (lib: L.Library) => L.Library, from: "user" | "service" | "account" = "user", tagsToo = true) {
    const before = this.state.library;
    // A folder (from an older app, another device or filed here) becomes a tag (#187); items of the
    // same article become one (#253); every tag has its topic, and a feed's tag follows its topic.
    // Not halfway a sync (tagsToo): the tags came in, the articles with their new names not yet, and a
    // tag renamed or removed elsewhere would be made again from the old name.
    const library = tidied(change(before), tagsToo);
    if (library === before) return;
    // When the user last changed each saved item here, for "the later change wins" with a service
    // (#145). Not what a sync brought: that is as old as it was there.
    if (from === "user" && before.items !== library.items) {
      const old = new Map(before.items.map((i) => [i.key, i]));
      const now = Date.now();
      for (const i of library.items) if (old.get(i.key) !== i) this.editedAt[i.key] = now;
    }
    // Saved shows the items, so a change from anywhere (this page, another device, the service) shows at once.
    this.set({ library, selection: L.selectionExists(library, this.state.selection), savedFilter: Saved.shownFilter(library, this.state.savedFilter) });
    void this.store();
    if (from !== "account") this.scheduleSync(before, library);
  }

  /** The library as this tab last read or wrote it, and its revision then (libraryStore.ts). */
  private stored: L.Library = L.emptyLibrary();
  private revision: string | null = null;
  /** What goes into storage in the same step as the library as it is when this was set (writeLibrary). */
  private along: Along = { values: new Map(), bound: null };
  /** The write that is running, and the one waiting for it: that one takes in every change until it starts. */
  private writing: Promise<void> = Promise.resolve();
  private nextWrite: Promise<void> | null = null;
  /** Storage refused the last write (it is full): said once, and tried again with every next change. */
  private storageRefuses = false;
  /** Another account is coming in here (another tab), or the stored library couldn't be read: this tab writes and syncs nothing more. */
  private frozen = false;

  /** Stores what changed; says so when that fails. The changes stay in this tab and go along with the next write. */
  private store(): Promise<void> {
    return this.flush().catch(() => {
      if (this.storageRefuses || this.frozen) return;
      this.storageRefuses = true;
      this.messageHandler?.(t("storageFailed"));
    });
  }

  /** Stores what changed since the last write, on top of what other tabs stored meanwhile; rejects when that fails. */
  private flush(): Promise<void> {
    if (this.nextWrite) return this.nextWrite;
    const next = this.writing.then(() => {
      this.nextWrite = null;
      return locked("content-library", () => this.writeChanges());
    });
    this.nextWrite = next;
    this.writing = next.catch(() => undefined);
    return next;
  }

  private async writeChanges(): Promise<void> {
    if (this.frozen) throw new Error("frozen");
    const revision = await libraryRevision();
    if (revision !== this.revision) {
      const disk = await loadLibrary();
      const local = this.state.library;
      const library = rebase(this.stored, local, disk);
      this.stored = disk;
      this.revision = revision;
      if (library !== local) this.set({ library, selection: L.selectionExists(library, this.state.selection), savedFilter: Saved.shownFilter(library, this.state.savedFilter) });
    }
    // The library and what goes along are taken at the same moment.
    const library = this.state.library;
    const along = this.along;
    // A base says what the settings were too: stored without them, another device's change would look undone here.
    // So too when the ones of a refused write still wait here: what was set since is newer.
    if (along.bound?.values.has("settings") || (this.settingsPending && along.bound?.values.has("syncBase"))) along.bound!.values.set("settings", this.state.settings);
    this.along = { values: new Map(), bound: null };
    const changes = changesBetween(this.stored, library);
    const mine = crypto.randomUUID();
    try {
      if (!(await writeLibrary(changes, false, mine, along))) this.signedInElsewhere = along.bound!.key;
    } catch (e) {
      // It goes along with the next write, but for what was set again since.
      const { values, bound } = this.along;
      const old = along.bound && this.accountKey() === along.bound.key && (!bound || bound.key === along.bound.key) ? along.bound : null;
      this.along = {
        values: new Map([...along.values, ...values]),
        bound: old ? { key: old.key, values: new Map([...old.values, ...(bound?.values ?? [])]), rows: new Map([...old.rows, ...(bound?.rows ?? [])]) } : bound,
      };
      throw e;
    }
    if (!isEmpty(changes)) {
      this.revision = mine;
      this.tell("library");
    }
    this.stored = library;
    this.storageRefuses = false;
  }

  /** The account this tab synced with, once another one turned out to be signed in to by another tab. */
  private signedInElsewhere: string | null = null;

  /** Stores [values] (undefined removes one) together with the library as it is now. */
  private storeAlong(values: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(values)) this.along.values.set(key, value);
    return this.flush();
  }

  /** A change to the document's part, the items or read marks is synced soon. */
  private scheduleSync(before: L.Library, after: L.Library) {
    const changed =
      S.encode(S.documentOf(before)) !== S.encode(S.documentOf(after)) ||
      before.items !== after.items ||
      before.articles.length !== after.articles.length ||
      before.articles.some((a, i) => a.read !== after.articles[i].read);
    if (changed) this.syncSoon();
  }

  /** Syncs a moment after the last of a row of changes. */
  private syncSoon() {
    if (!this.accountKey() && !this.state.instapaper) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.sync(), S.CHANGE_DELAY_MS);
  }

  updateSettings(patch: Partial<Settings>, syncSoon = true) {
    const before = this.state.settings;
    const settings = { ...before, ...patch };
    this.set({ settings });
    if (this.frozen) return;
    if (Object.keys(patch).every((key) => key === "lastSyncedAt")) this.storeLastSynced();
    else void this.storeSettings();
    if (syncSoon && !sameValues(SS.syncedSettings(before), SS.syncedSettings(settings))) this.syncSoon();
  }

  /**
   * When the last sync was goes apart from the settings: every sync ends with it, and storing them all then
   * would put back what another tab changed a moment before.
   */
  private storeLastSynced() {
    save(LAST_SYNCED_KEY, this.state.settings.lastSyncedAt).then(() => this.tell("settings"), () => undefined);
    // Settings on their way to storage count as stored once these are the ones that were.
    if (this.settingsPending) void this.storeSettings();
  }

  private settingsStored: Promise<void> = Promise.resolve();
  /** The settings as they are now aren't in storage yet: being stored, or refused. */
  private settingsPending = false;

  private storeSettings(): Promise<void> {
    const settings = this.state.settings;
    this.settingsPending = true;
    this.settingsStored = save("settings", settings).then(() => {
      if (this.state.settings === settings) this.settingsPending = false;
      this.tell("settings");
    });
    // Said as for the library (store); a later change of either tries again.
    this.settingsStored.catch(() => !this.storageRefuses && this.messageHandler?.(t("storageFailed")));
    return this.settingsStored;
  }

  /** The settings and the Instapaper sign-in as another tab stored them; what this tab lists (unread only) stays its own. */
  private async readShared(): Promise<void> {
    // What this tab couldn't store yet is newer than what is there.
    await this.settingsStored.catch(() => this.storeSettings()).catch(() => undefined);
    await this.flush();
    const before = this.state;
    const [settings, instapaper, lastSyncedAt] = await Promise.all([load<Partial<Settings>>("settings"), load<InstapaperSession>("instapaper"), load<number | null>(LAST_SYNCED_KEY)]);
    // Changed here meanwhile: that change is stored after what was just read.
    if (settings && !this.settingsPending && this.state.settings === before.settings) {
      const next = { ...settingsOf(settings, lastSyncedAt), unreadOnly: before.settings.unreadOnly };
      if (JSON.stringify(next) !== JSON.stringify(before.settings)) this.set({ settings: next });
    }
    if (this.state.instapaper === before.instapaper && instapaper?.token !== before.instapaper?.token) this.set({ instapaper: instapaperOf(instapaper) });
  }

  /** Where Feeds and Saved were last, so switching between them (the navigation bar) goes back there. */
  private lastFeeds: L.Selection = { kind: "all" };

  select(selection: L.Selection) {
    // Another feed or folder starts afresh; Saved and back, or the same one again, keeps the
    // articles read this visit in the Unread list (#157).
    const fresh = selection.kind !== "saved" && !L.sameSelection(selection, this.lastFeeds);
    if (selection.kind !== "saved") this.lastFeeds = selection;
    this.set(fresh ? { selection, readThisVisit: new Set(), inboxOpen: false } : { selection, inboxOpen: false });
  }

  /** Saved, on a tab and with filters (the sidebar, the tabs and the chips). */
  showSaved(filter: Saved.SavedFilter = this.state.savedFilter) {
    this.set({ savedFilter: Saved.shownFilter(this.state.library, filter) });
    if (this.state.selection.kind !== "saved") this.select({ kind: "saved" });
  }

  /** Feeds or Saved, where it was last (the navigation bar). */
  showSection(saved: boolean) {
    if (this.state.inboxOpen) this.set({ inboxOpen: false });
    if ((this.state.selection.kind === "saved") === saved) return;
    if (saved) this.showSaved();
    else this.select(L.selectionExists(this.state.library, this.lastFeeds));
  }

  /** The whole library, as stored: what the senders' pages list. */
  libraryNow(): L.Library {
    return this.state.library;
  }

  /** The library the feed lists show: without the articles the hidden words leave out. */
  private listed(): L.Library {
    return withoutHidden(this.state.library, hiddenWords(this.state.settings.hiddenWords));
  }

  private openHandler: ((article: L.Article) => void) | null = null;

  /** Where an article asked for by a sender's page (Open newest) opens: App.tsx's reader. */
  onOpenRequest(handler: (article: L.Article) => void) {
    this.openHandler = handler;
    return () => {
      if (this.openHandler === handler) this.openHandler = null;
    };
  }

  /** Opens the article with this key (as the lists show it) in the reader, out of the dialogs. */
  requestOpen(key: string) {
    const article = this.state.library.articles.find((a) => L.articleKey(a) === key);
    if (article) this.openHandler?.(article);
  }

  /** A change to the newsletter senders' choices (newsletterSenders.ts), synced. */
  editSenders(change: (rules: SenderRule[]) => SenderRule[]) {
    this.updateSettings({ newsletterSenders: encodeSenders(change(decodeSenders(this.state.settings.newsletterSenders))) });
  }

  /** A change to the senders' choices with a message offering Undo, which puts back the choices as they were (Mute, Combine with). */
  editSendersUndoable(text: string, change: (rules: SenderRule[]) => SenderRule[]) {
    const before = this.state.settings.newsletterSenders;
    this.editSenders(change);
    this.messageHandler?.(text, { label: t("undo"), run: () => this.updateSettings({ newsletterSenders: before }) });
  }

  /**
   * Unsubscribe from a newsletter sender (2026-11-15): the feed loader unsubscribes with its newest
   * email (without a way to do so in it, with `open`, the one being read), or says what to open. As on Android. A page opened after the answer may be blocked as a
   * pop-up, so then the message offers Open, a fresh click.
   */
  async unsubscribeSender(sender: NewsletterSender, open: L.Article | null = null) {
    const say = (text: string, action?: { label: string; run: () => void }) => this.messageHandler?.(text, action);
    const emails = emailsToTry(this.state.library.articles, sender, open);
    const none = t("newsletterUnsubscribeNone").replace("{name}", () => sender.name);
    let answer: UnsubscribeAnswer | null = { kind: "none" };
    for (const email of emails) {
      answer = await unsubscribe(email.feedUrl, emailIdOf(email.id)!);
      if (answer?.kind !== "none") break;
    }
    if (!answer) return say(t("newsletterUnsubscribeFailed"));
    switch (answer.kind) {
      case "done":
        return say(t("newsletterUnsubscribeDone").replace("{name}", () => sender.name));
      case "open": {
        // Opened without its opener (noopener). Blocked as a pop-up (the answer took a while): Open, a fresh click, opens it.
        const opened = window.open(answer.url, "_blank");
        if (opened) {
          opened.opener = null;
          return;
        }
        return say(t("newsletterUnsubscribeOpen").replace("{name}", () => sender.name), { label: t("open"), run: () => void window.open(answer.url, "_blank", "noopener,noreferrer") });
      }
      case "mailto":
        window.location.href = answer.uri;
        return;
      case "none":
        return say(none);
    }
  }

  private messageHandler: ((text: string, action?: { label: string; run: () => void }) => void) | null = null;

  /** Where the app's own messages (with Undo) show: the page's message area. */
  onMessage(handler: (text: string, action?: { label: string; run: () => void }) => void) {
    this.messageHandler = handler;
    return () => {
      if (this.messageHandler === handler) this.messageHandler = null;
    };
  }

  /** Opens a newsletter sender's page (null closes it): from a sender chip, a newsletter's menu or the reader's sender line. */
  openSenderPage(sender: { feedUrl: string; key: string } | null) {
    this.set({ senderPage: sender ? { feedUrl: sender.feedUrl, key: sender.key } : null });
  }

  setUnreadOnly(unreadOnly: boolean) {
    if (unreadOnly === this.state.settings.unreadOnly) return;
    this.updateSettings({ unreadOnly });
    this.set({ readThisVisit: new Set() });
    // To Unread: a chip with nothing unread there lets go (hidden words count), as on Android.
    if (unreadOnly) {
      const listed = this.listed();
      const next = L.selectionForUnread(listed, this.state.selection);
      if (next !== this.state.selection) this.select(next);
    }
  }

  private fetch = (url: string) => fetchViaProxy(url);

  /** Checks every feed. Only a refresh you ask for starts the Unread list afresh (#157). */
  async refresh(byYou = true) {
    if (this.state.refreshing) return;
    this.set(byYou ? { refreshing: true, readThisVisit: new Set() } : { refreshing: true });
    try {
      // Read marks and feeds from other devices first, so they apply to the new articles. Instapaper
      // goes on meanwhile: the feeds don't wait for it (#269).
      await this.syncAccount();
      await this.loadFeeds();
    } finally {
      this.set({ refreshing: false });
    }
    void this.findIcons();
  }

  /**
   * Loads every feed, those that come meanwhile (an import, another device) included. What the feed
   * loader has no room for now is loaded after a wait, with the others' articles shown already.
   */
  private async loadFeeds() {
    const problems = new Map<string, FetchProblem | "notAFeed">();
    const tried = new Set<string>();
    let busy: string[] = [];
    const load = async (url: string) => {
      const fetched = await this.fetch(url);
      return parseFeed(fetched.text, fetched.url);
    };
    for (let round = 0; ; round++) {
      const again = new Set(busy);
      const urls = this.state.library.feeds.map((f) => f.url).filter((url) => again.has(url) || !tried.has(url));
      if (urls.length === 0) break;
      const results = new Map<string, ReturnType<typeof parseFeed>>();
      busy = [];
      let next = 0;
      const worker = async () => {
        while (next < urls.length) {
          const url = urls[next++];
          tried.add(url);
          // Full: the others would be refused too.
          if (busy.length > 0 && round < BUSY_ROUNDS) {
            busy.push(url);
            continue;
          }
          try {
            const known = new Set(this.state.library.articles.filter((a) => a.feedUrl === url).map((a) => a.id));
            results.set(url, await readOn(url, await load(url), known, load));
          } catch (e) {
            if (isBusy(e) && round < BUSY_ROUNDS) busy.push(url);
            else problems.set(url, e instanceof FetchError ? e.kind : "notAFeed");
          }
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      const now = Date.now();
      this.updateLibrary((lib) => L.mergeFeeds(lib, results, now));
      this.set({ problems: new Map(problems) });
      if (busy.length > 0) await wait(BUSY_WAIT_MS);
    }
  }

  /** Feeds whose home page couldn't be read since this page was opened, so they aren't asked for at every refresh. */
  private readonly iconsTried = new Set<string>();

  /** Website icons: the icon the home page names, else /favicon.ico (loaded by the browser). */
  private async findIcons() {
    for (const feed of this.state.library.feeds.filter((f) => !f.iconUrl && siteOfFeed(f) && !this.iconsTried.has(f.url))) {
      try {
        const page = await this.fetch(siteOfFeed(feed)!);
        const doc = new DOMParser().parseFromString(shallow(page.text), "text/html");
        const links = Array.from(doc.querySelectorAll<HTMLLinkElement>("link[rel~='icon'][href], link[rel='apple-touch-icon'][href]"));
        const best = links
          .filter((l) => !(l.getAttribute("href") ?? "").startsWith("data:") && !/\.svg(\?|$)/i.test(l.getAttribute("href") ?? ""))
          .sort((a, b) => size(b) - size(a))[0];
        const icon = new URL(best?.getAttribute("href") ?? "/favicon.ico", page.url);
        icon.protocol = "https:";
        this.updateLibrary((lib) => L.setFeedIcon(lib, feed.url, icon.toString()));
      } catch (e) {
        // No connection, or no room at the feed loader: at the next refresh.
        if (e instanceof FetchError && (e.kind === "offline" || e.kind === "busy")) return;
        // The first letter is shown. Nothing is stored: that would go to the phone too, which may have the page.
        this.iconsTried.add(feed.url);
      }
    }
  }

  async addFeed(input: string, folderId: string | null): Promise<{ added: string; title: string } | "already" | "invalid" | "none" | FetchError["kind"]> {
    const result = await findFeed(input, this.fetch);
    if (result.kind === "invalid" || result.kind === "none") return result.kind;
    if (result.kind === "failed") return result.error.kind;
    const key = feedKey(result.url);
    if (this.state.library.feeds.some((f) => feedKey(f.url) === key)) return "already";
    const now = Date.now();
    this.updateLibrary((lib) =>
      L.mergeFeed(
        L.addFeed(lib, { ...L.newFeed(result.url, result.feed.title), siteUrl: result.feed.siteUrl, folderId: lib.folders.some((f) => f.id === folderId) ? folderId : null }),
        result.url,
        result.feed,
        now,
      ),
    );
    void this.findIcons();
    return { added: result.url, title: this.state.library.feeds.find((f) => f.url === result.url)?.title || result.feed.title };
  }

  removeFeed = (url: string) => this.updateLibrary((lib) => L.removeFeed(lib, url));
  /** This account's newsletter addresses, every tag's made first (and their feeds in step); null when signed out or offline. */
  newsletterAddresses = async (): Promise<NewsletterAddress[] | null> => {
    const key = this.accountKey();
    // After a sync that is running: the tags it brings have their addresses then.
    return key ? locked("content-sync", async () => (this.accountKey() === key ? this.keepNewsletters(new AccountClient(key), false) : null)) : null;
  };
  /**
   * Get a new address (2026-11-15), as on Android: newsletter address `code` gets a new email address,
   * the old one taking mail for 14 more days; null (and a message) when it couldn't. Same feed, so
   * the library stays as it is.
   */
  renewNewsletterAddress = async (code: string): Promise<NewsletterAddress | null> => {
    const key = this.accountKey();
    const renewed = key ? await new AccountClient(key).renewNewsletter(code).catch(() => null) : null;
    if (!renewed) this.messageHandler?.(t("newsletterNewAddressFailed"));
    return renewed;
  };
  /** The tags (by id) whose newsletter addresses were last put in step (with the account's key), and when that last failed. */
  private newsletterTags: string | null = null;
  private newsletterFailed: { tags: string; at: number } | null = null;
  /**
   * Every tag, and No tag, has a newsletter address (newsletterAddresses.ts), as on Android: after a
   * sync whose tags differ from the last time, asks the feed loader for the missing ones, removes
   * those whose tag has long been gone, and puts the library's Newsletters feeds in step. A failure
   * (offline, or no addresses on the server) is tried again after a while; not `afterSync`: now (the
   * Newsletter feeds page is open).
   */
  private async keepNewsletters(client: AccountClient, afterSync = true): Promise<NewsletterAddress[] | null> {
    const folders = this.state.library.folders;
    const tags = `${this.accountKey()}\u0000${folders.map((f) => f.id).join("\u0000")}`;
    if (afterSync) {
      if (tags === this.newsletterTags) return null;
      if (this.newsletterFailed?.tags === tags && Date.now() - this.newsletterFailed.at < NEWSLETTER_RETRY_MS) return null;
    }
    try {
      const hashes = await tagHashes(folders);
      let list = await client.newsletters();
      // Only right after a sync: before it this browser may not have the other devices' tags yet, and
      // an address that goes takes its newsletters along.
      let all = true;
      const gone: NewsletterAddress[] = [];
      for (const a of afterSync ? orphans(this.state.library, hashes, list, Date.now()) : []) {
        // Saved on a device that didn't know the tag was gone: the email is all there is of it.
        if (await this.keepNewsletterTexts(savedOf(this.state.library, [a.feedUrl]))) gone.push(a);
        else all = false;
      }
      for (const a of gone) await client.deleteNewsletter(a.code);
      const missing = missingTags(folders, hashes, list);
      try {
        for (const id of missing) await client.createNewsletter(id);
      } catch {
        // More tags than an account can have addresses, or too many at once: the others still work.
        all = false;
      }
      if (gone.length > 0 || missing.length > 0) list = await client.newsletters();
      const before = this.state.library;
      // The tags as they are now (one may have come meanwhile): their hashes too.
      const now = await tagHashes(this.state.library.folders);
      if (!(await this.keepBeforeGone(savedInGone(this.state.library, reconcile(this.state.library, now, list, "").feeds)))) throw new Error("A saved newsletter's text couldn't be kept");
      this.updateLibrary((lib) => reconcile(lib, now, list, t("newsletters")));
      if (afterSync && all) this.newsletterTags = tags;
      this.newsletterFailed = all ? null : { tags, at: Date.now() };
      if (this.state.library.feeds.some((f) => !before.feeds.some((b) => b.url === f.url))) void this.refresh(false);
      return list;
    } catch {
      this.newsletterFailed = { tags, at: Date.now() };
      return null;
    }
  }
  renameFeed = (url: string, title: string) => this.updateLibrary((lib) => L.renameFeed(lib, url, title));
  moveFeed = (url: string, folderId: string | null) => this.updateLibrary((lib) => L.moveFeed(lib, url, folderId));
  /** A new topic, or the one that already has this name (a name is never there twice). */
  addFolder = (title: string, icon: string) => {
    const id = topicNamed(this.state.library, title)?.id ?? crypto.randomUUID();
    this.updateLibrary((lib) => addTopic(lib, id, title, icon));
    return id;
  };
  /** Renames a topic (null: keeps its name, or its icon) on its feeds and saved articles; another topic's name changes nothing. */
  updateFolder = (id: string, title: string | null, icon: string | null) => this.updateLibrary((lib) => renameTopic(lib, id, title, icon));
  /** Its feeds and saved articles stay, without the topic; its newsletter feed goes with it, and so does its address. */
  removeFolder = async (id: string): Promise<boolean> => {
    // Its newsletters are deleted with its address: the text of the saved ones is in the account first.
    if (!(await this.keepNewsletterTexts(savedNewsletters(this.state.library, id)))) {
      const name = this.state.library.folders.find((f) => f.id === id)?.title ?? "";
      this.messageHandler?.(t("removeFolderFailed").replace("{name}", () => name));
      return false;
    }
    const codes = this.state.library.feeds.filter((f) => f.folderId === id).flatMap((f) => codeOfFeed(f.url) ?? []);
    this.updateLibrary((lib) => removeTopic(lib, id));
    const key = this.accountKey();
    if (key) for (const code of codes) void new AccountClient(key).deleteNewsletter(code).catch(() => undefined);
    return true;
  };
  /** The saved newsletters (account and item) whose text went to the account on this visit: once each. */
  private keptTexts = new Set<string>();
  /**
   * Stores the text of saved newsletters in the account, like any saved article's (sharedText.ts): the
   * email itself is gone after 90 days, or with its tag. A shorter text stored before is replaced. False
   * when one couldn't be stored. Without an account nothing is stored, and no email is deleted either.
   */
  keepNewsletterTexts = async (newsletters: KeptNewsletter[]): Promise<boolean> => {
    const account = this.accountKey();
    if (!account) return true;
    const client = new AccountClient(account);
    const keep = async ({ key, url, html }: KeptNewsletter): Promise<boolean> => {
      // A long email is here only in part (library.ts); its page has all of it.
      const whole = html && html.length < L.MAX_HTML_LENGTH ? html : await this.loadEmail(url);
      const own = whole ?? html;
      if (!own) return true;
      return (await client.storeEmail(key, own)) !== null;
    };
    const kept = await Promise.all(
      newsletters
        .filter((n) => !this.keptTexts.has(`${account} ${n.key}`))
        .map(async (n) => {
          const done = await keep(n).catch(() => false);
          if (done) this.keptTexts.add(`${account} ${n.key}`);
          return done;
        }),
    );
    return kept.every(Boolean);
  };
  /** A newsletter's email from the feed loader; null when it is gone there already: what is here is all there is. */
  private loadEmail = (url: string): Promise<string | null> =>
    whenFree(() => fetchViaProxy(url, true), 3).then(
      (page) => emailIn(page.text),
      (e) => {
        if (e instanceof FetchError && e.kind === "notFound") return null;
        throw e;
      },
    );
  /** The saved newsletters the account didn't take before their feed went, so this browser keeps their text itself. */
  private keptHere = new Set<string>();
  /**
   * Keeps the text of saved newsletters whose email goes from this browser (their tag was removed on
   * another device): in the account, or else here, where the reader finds it and stores it later. False
   * when neither worked: then the emails must stay.
   */
  private async keepBeforeGone(newsletters: KeptNewsletter[]): Promise<boolean> {
    const account = this.accountKey();
    const todo = newsletters.filter((n) => ![this.keptTexts, this.keptHere].some((kept) => kept.has(`${account} ${n.key}`)));
    if (!account) return false;
    for (const one of todo) {
      if (await this.keepNewsletterTexts([one])) continue;
      try {
        await keepOnlyCopy(one.url, one.html!);
      } catch {
        return false;
      }
      this.keptHere.add(`${account} ${one.key}`);
    }
    return true;
  }
  /** The topics in a new order, by id (#314: dragging their chips). */
  reorderTopics = (ids: string[]) => this.updateLibrary((lib) => reorderTopics(lib, ids));
  /** Merges one topic into another: its feeds and saved articles go to `intoId`. */
  /** Up or down within its folder, as Manage feeds lists it. */
  moveFeedBy = (url: string, delta: number) => this.updateLibrary((lib) => L.moveWithinFolder(lib, url, delta));
  /** Manage feeds' drag: one topic's feeds (null: those without one) in a new order. */
  reorderFeedsIn = (folderId: string | null, urls: string[]) => this.updateLibrary((lib) => L.reorderFeedsIn(lib, folderId, urls));
  moveFeedInto = (url: string, folderId: string | null, urls: string[]) => this.updateLibrary((lib) => L.moveFeedInto(lib, url, folderId, urls));
  moveFolderBy = (id: string, delta: number) =>
    this.updateLibrary((lib) => ({ ...lib, folders: L.reorder(lib.folders, lib.folders.findIndex((f) => f.id === id), delta) }));

  setRead(keys: Set<string>, read: boolean) {
    this.updateLibrary((lib) => L.setRead(lib, keys, read));
  }

  /**
   * Opening an article marks it read; it stays in the Unread list until the list changes. A saved
   * item has no read state (archiving is an action of its own), but the feed article it was saved
   * from counts as read, like on Android (#157).
   */
  open(article: L.Article) {
    const itemKey = Saved.itemKeyOf(article);
    if (itemKey !== null) {
      const item = this.state.library.items.find((i) => i.key === itemKey);
      const fromFeed = item && Saved.feedArticleOf(item, this.state.library);
      if (fromFeed && !fromFeed.read) this.setRead(new Set([L.articleKey(fromFeed)]), true);
      // Opening an unread newsletter reads it, however it was opened.
      if (item?.unread) this.markNewsletterRead(item.key);
      // In the inbox too, also with j and k.
      if (item) this.markInboxRead(item.key);
      return;
    }
    const key = L.articleKey(article);
    this.set({ readThisVisit: new Set([...this.state.readThisVisit, key]) });
    if (!article.read) this.setRead(new Set([key]), true);
  }

  /** Read ⇄ unread, by hand (the row's button, ⋮, m): one marked read stays in the Unread list, like opened ones. */
  toggleRead(article: L.Article) {
    const key = L.articleKey(article);
    const current = this.state.library.articles.find((a) => L.articleKey(a) === key);
    if (!current) return;
    if (!current.read) this.set({ readThisVisit: new Set([...this.state.readThisVisit, key]) });
    this.setRead(new Set([key]), !current.read);
  }

  /** Mark as read on scroll: the articles stay in the Unread list until the list changes. */
  markScrolledPast(keys: Set<string>) {
    if (keys.size === 0) return;
    this.set({ readThisVisit: new Set([...this.state.readThisVisit, ...keys]) });
    this.setRead(keys, true);
  }

  /**
   * Scrolled through to All caught up at the end of Unread (Mark as read on scroll): done with the
   * section, like Mark all as read, so nothing read stays in the Unread list and it shows the All
   * caught up page. Everything scrolled past is already marked read.
   */
  finishScrollRead() {
    this.set({ readThisVisit: new Set() });
  }

  /**
   * New articles came in above the ones on screen and the list went to the top (#394): it starts
   * afresh, like after a refresh, so the articles read this visit leave the Unread list instead of
   * waiting under the new ones to be scrolled past again.
   */
  newArticlesOnTop() {
    if (this.state.readThisVisit.size > 0) this.set({ readThisVisit: new Set() });
  }

  /** Done with the section: everything unread in it is read, and nothing read stays in the Unread list (#157). */
  markAllRead(): Set<string> {
    // What the list shows: not the articles the hidden words leave out.
    const keys = L.unreadKeys(this.listed(), this.state.selection);
    this.set({ readThisVisit: new Set() });
    this.setRead(keys, true);
    return keys;
  }

  importOpml(text: string): number | null {
    const entries = parseOpml(text);
    if (entries.length === 0) return null;
    let added = 0;
    this.updateLibrary((lib) => {
      const [out, count] = importOpml(lib, entries, () => crypto.randomUUID());
      added = count;
      return out;
    });
    if (added > 0) void this.refresh(false);
    return added;
  }

  exportOpml = () => writeOpml("Content", this.state.library);

  // Instapaper (docs/instapaper.md). Sign-in happens on Instapaper's own page; the token stays in this
  // browser. The sign-in is also the Reader account that syncs the library (docs/account.md).

  /** From a click: leaves for Instapaper's sign-in page, which sends the user back to CALLBACK_PATH. */
  connectInstapaper() {
    const state = newState();
    sessionStorage.setItem(INSTAPAPER_STATE_KEY, state);
    location.assign(authorizeUrl(state));
  }

  private async finishInstapaperSignIn(search: string) {
    const answer = parseCallback(search);
    const expected = sessionStorage.getItem(INSTAPAPER_STATE_KEY);
    sessionStorage.removeItem(INSTAPAPER_STATE_KEY);
    history.replaceState(null, "", "/");
    if (answer.kind !== "code" || !expected || answer.state !== expected) {
      this.set({ instapaperNotice: "failed" });
      return;
    }
    try {
      const session = await exchangeCode(answer.code);
      await remove(INSTAPAPER_SYNC_KEY).catch(() => undefined);
      await remove(INSTAPAPER_HIGHLIGHTS_KEY).catch(() => undefined);
      // Instapaper is only a connected service (#215): the account it would open isn't kept.
      await this.setInstapaper(session);
      this.set({ instapaperNotice: "signedIn" });
      this.updateLive();
      void this.sync();
    } catch {
      this.set({ instapaperNotice: "failed" });
    }
  }

  clearInstapaperNotice() {
    this.set({ instapaperNotice: null });
  }

  // The Content account (#166, docs/account.md): an emailed sign-in link, or opened by Instapaper.

  /** Emails a sign-in link to email (signed in: a link that adds it to this account). False when it couldn't be sent. */
  sendEmailLink = async (email: string): Promise<"sent" | "tooSoon" | "failed"> => {
    try {
      // Signed out on another device: this browser's key says nothing any more, so an ordinary sign-in link.
      await sendEmailLink(email, this.accountKey()).catch((e) => {
        if (!(e instanceof SyncError) || e.problem !== "signedOut" || !this.accountKey()) throw e;
        return sendEmailLink(email, null);
      });
      await save(LINK_ASKED_KEY, email.trim().toLowerCase()).catch(() => undefined);
      return "sent";
    } catch (e) {
      return e instanceof SyncError && e.problem === "tooSoon" ? "tooSoon" : "failed";
    }
  };

  private async finishEmailLink(hash: string) {
    history.replaceState(null, "", "/");
    const token = emailLinkToken(hash);
    const before = this.accountKey();
    const result = token ? await finishEmailLink(token, before) : "failed";
    if (typeof result === "string") {
      this.set({ accountNotice: result });
      return;
    }
    if (!result.key) {
      if (this.state.account) await this.setAccount({ ...this.state.account, email: result.email });
      this.set({ accountNotice: "emailAdded" });
      return;
    }
    await this.signInWith({ key: result.key, email: result.email }, before);
  }

  /** The page was closed or loaded again while it asked whether to sign in: it asks again. */
  private async askSignInAgain() {
    const current = this.accountKey();
    if (current) await this.dropWaiting(current);
    for (const session of await this.waitingSignIns()) {
      // The answer to one can end another.
      if ((await this.waitingSignIns()).some((s) => s.key === session.key)) await this.signInWith(session, this.accountKey(), true);
    }
  }

  /** Signed in to the account of `key` now: a question that still waited for that account is over, and its key signed out. */
  private async dropWaiting(key: string) {
    for (const session of await this.waitingSignIns()) {
      if (switchesAccount(session.key, key)) continue;
      if ((await this.keepWaiting(session, false)) && session.key !== key) void new AccountClient(session.key).signOut().catch(() => undefined);
    }
  }

  private waitingSignIns = () => load<SignIn[]>(SIGN_IN_WAITING_KEY).then((list) => list ?? [], () => [] as SignIn[]);

  /** Keeps `session` until its question is answered (`waits`), or forgets it. Whether that could be stored. */
  private keepWaiting(session: SignIn, waits: boolean): Promise<boolean> {
    return locked("content-sign-in", async () => {
      const others = (await this.waitingSignIns()).filter((s) => s.key !== session.key);
      const list = waits ? [...others, session] : others;
      await (list.length > 0 ? save(SIGN_IN_WAITING_KEY, list) : remove(SIGN_IN_WAITING_KEY));
      return true;
    }).catch(() => false);
  }

  /** Signs in with the key a link gave, after the question when it needs one (always when it `waited` for an answer before). */
  private async signInWith(session: SignIn, before: string | null, waited = false) {
    // Another account than the one this browser holds things of (signed in here now, or before a
    // sign-out): those stay with that account, so this browser starts empty and the new account's
    // library comes down.
    const last = await load<LastAccount>(LAST_ACCOUNT_KEY).catch(() => undefined);
    const replaces = belongsToAnother(before, last, session);
    const asked = await load<string>(LINK_ASKED_KEY).catch(() => undefined);
    const { feeds, items } = this.state.library;
    // A link someone else sent would otherwise take this library, or all that is added later, into their account.
    const unexpected = asked !== session.email.trim().toLowerCase() && !(before && !replaces);
    // Also without articles: a connected Instapaper or hidden words would go along as well.
    const personal = SS.hasPersonal(SS.syncedSettings(this.state.settings, {}, this.state.instapaper?.token ?? ""));
    const empty = feeds.length === 0 && items.length === 0 && !personal;
    if (waited || unexpected || (replaces && !empty)) {
      const kept = await this.keepWaiting(session, true);
      const yes = await new Promise<boolean>((resolve) => {
        this.answerSignIn = resolve;
        const loses = replaces && !empty ? (this.state.account?.email ?? last?.email ?? "") : null;
        this.set({ signInQuestion: { email: session.email, replaces: loses, empty } });
      });
      this.set({ signInQuestion: null });
      // Answered in another tab meanwhile: that answer counts, also when it was yes and this one is no.
      if (kept && !(await this.waitingSignIns()).some((s) => s.key === session.key)) return;
      await this.keepWaiting(session, false);
      if (!yes) {
        void new AccountClient(session.key).signOut().catch(() => undefined);
        return;
      }
      // The question can have waited for days: a key that was signed out meanwhile must not replace anything here.
      if (await keyRefused(session.key)) {
        this.set({ accountNotice: "failed" });
        return;
      }
    }
    await remove(LINK_ASKED_KEY).catch(() => undefined);
    // Deleted on another device and made again: what was synced with the old one says nothing about this one.
    // Not known (also: signed out here before, and forgetting may have failed): then so too, as both sides stay when they are combined.
    const again = !replaces && before !== session.key && (before === null || (await keyRefused(before)) !== false);
    const old = this.state.account;
    // A sync that is running stops, and other tabs do too, before anything of the old account is cleared.
    this.set({ account: null });
    if (replaces) this.tell("leaving");
    try {
      await locked("content-sync", async () => {
        if (replaces) await this.startEmpty();
        else if (again) await this.forgetSynced();
        await save("account", session);
        await this.setAccount(session);
      });
    } catch {
      // This browser couldn't store it: still the old account's, which brings back what was cleared.
      void new AccountClient(session.key).signOut().catch(() => undefined);
      this.set({ account: old, accountNotice: "failed" });
      if (replaces) this.tell("changed");
      return;
    }
    if (replaces && before) void new AccountClient(before).signOut().catch(() => undefined);
    await this.dropWaiting(session.key);
    this.tell("changed");
    this.set({ accountNotice: "signedIn" });
    this.updateLive();
    // The server forgot this browser's push address with the old key.
    if (!replaces) void this.renewNotifications();
    void this.sync();
  }

  private answerSignIn: ((yes: boolean) => void) | null = null;

  /** The answer to signInQuestion. */
  confirmSignIn(yes: boolean) {
    this.answerSignIn?.(yes);
    this.answerSignIn = null;
  }

  /**
   * Messages taken in whose removal from the account's inbox didn't get through, by the account's
   * key: they are not taken in a second time, which would bring back one the user removed since.
   */
  private takenIn: { key: string; ids: Set<string> } = { key: "", ids: new Set() };

  /** What other Content users shared (#167): into the app's inbox (#246), then out of the account's; says what arrived. `syncAgain` saves them as items in the account. */
  private async takeInShared(client: AccountClient, syncAgain: () => Promise<void>) {
    const inbox = await client.inbox().catch(() => [] as InboxMessage[]);
    if (inbox.length === 0) return;
    if (this.frozen) return;
    const key = this.accountKey() ?? "";
    if (this.takenIn.key !== key) this.takenIn = { key, ids: new Set() };
    const taken = this.takenIn.ids;
    const fresh = inbox.filter((m) => !taken.has(m.id));
    if (fresh.length > 0) {
      let received: Received | null = null;
      this.updateLibrary((lib) => {
        const result = takeInShared(lib, fresh, Date.now());
        received = result.received;
        return result.library;
      });
      if (received && (received as Received).count > 0) this.set({ received });
      // Stored here and saved in the account first: taken out of the inbox before that, they would be in this browser only.
      await this.flush();
      for (const m of fresh) taken.add(m.id);
    }
    await syncAgain();
    const ids = inbox.map((m) => m.id);
    const done = await client.inboxDone(ids).then(
      () => true,
      () => false,
    );
    if (done) for (const id of ids) taken.delete(id);
  }

  clearReceived() {
    this.set({ received: null });
  }

  /** Notifications in this browser (#235, notifications.ts): on, or off and why it can't be on. */
  notificationsOn = () => notificationsOn();

  private renewNotifications = () => renewNotifications(this.state.account ? new AccountClient(this.state.account.key) : null);

  turnOnNotifications = async (): Promise<TurnOnResult | "signedOut"> => {
    const account = this.state.account;
    if (!account) return "signedOut";
    try {
      return await turnOnNotifications(new AccountClient(account.key));
    } catch {
      return "failed";
    }
  };

  turnOffNotifications = () => turnOffNotifications(this.state.account ? new AccountClient(this.state.account.key) : null);

  /** Whether the account can share (#167): signed in, with an email address so they see who it's from. */
  canShare = () => Boolean(this.state.account?.email);

  /** The name on email's Gravatar profile (#234): "" when it has none, null when it couldn't be asked. Asked once per address on this page. */
  profileName = async (email: string): Promise<string | null> => {
    const clean = email.trim().toLowerCase();
    const known = this.names.get(clean);
    if (known !== undefined) return known;
    const account = this.state.account;
    if (!account) return null;
    try {
      const name = await new AccountClient(account.key).profileName(clean);
      this.names.set(clean, name);
      return name;
    } catch {
      return null;
    }
  };

  private names = new Map<string, string>();

  /** Whether the address has a Content account (#256: checked before it joins Save and share's people); null when that couldn't be asked. */
  hasAccount = async (email: string): Promise<boolean | null> => {
    const key = this.accountKey();
    if (!key) return null;
    try {
      return await new AccountClient(key).hasAccount(email);
    } catch {
      return null;
    }
  };

  /** Sends an article to a Content user (#167). */
  shareWithUser = async (to: string, items: SharedArticle[]): Promise<"sent" | "noAccount" | "signedOut" | "offline" | "failed"> => {
    const account = this.state.account;
    // Every account signs in with an email link, so it has an address; one without can't say who shares.
    if (!account?.email) return "signedOut";
    try {
      if (!(await new AccountClient(account.key).share(to, { email: account.email, name: "" }, items))) return "noAccount";
      // Offered first next time, on every device (#235).
      this.updateSettings({ recipients: rememberRecipient(this.state.settings.recipients, to) });
      return "sent";
    } catch (e) {
      return e instanceof SyncError && e.problem === "offline" ? "offline" : "failed";
    }
  };

  /** Remembers someone added in Edit people, first in the list, on every device (synced). */
  addRecipient = (email: string) => this.updateSettings({ recipients: rememberRecipient(this.state.settings.recipients, email) });

  /** Forgets someone shared with before: no longer offered, on every device (synced). */
  forgetRecipient = (email: string) => this.updateSettings({ recipients: forgetRecipient(this.state.settings.recipients, email) });

  clearAccountNotice() {
    this.set({ accountNotice: null });
  }

  private async setAccount(account: AccountSession | null) {
    if (account) {
      await save("account", account).catch(() => undefined);
      // Stays after signing out: whose library this browser holds (belongsToAnother).
      await save(LAST_ACCOUNT_KEY, lastAccountOf(account)).catch(() => undefined);
    } else await remove("account").catch(() => undefined);
    this.signedInElsewhere = null;
    this.set({ account });
  }

  /** How often another account took this browser: work begun before that must not go on in its library. */
  private emptied = 0;

  /**
   * Another account signs in here: nothing of the one before goes along. Its library, what was
   * synced, its Instapaper connection (which stays connected in that account), the people it shared
   * with, its hidden words, newsletter names and imports, the articles kept for reading again and
   * this browser's notifications. How the app looks (theme, reader, list) stays.
   */
  private async startEmpty() {
    this.emptied++;
    void turnOffNotifications(null);
    this.nothingSynced();
    await locked("content-library", async () => {
      const mine = crypto.randomUUID();
      // All in one step: an emptied library must never be compared with what was synced before.
      const settings = { ...this.state.settings, imports: {}, recipients: [], hiddenWords: "", newsletterSenders: "" };
      // Only when it is stored: after a failed switch, a next write would else empty the account that stays.
      const along: Along = { values: new Map<string, unknown>([...INSTAPAPER_KEYS.map((key) => [key, undefined] as const), ["settings", settings]]), bound: null };
      await writeLibrary(allOf(L.emptyLibrary()), true, mine, along);
      this.along = { values: new Map(), bound: null };
      this.stored = L.emptyLibrary();
      this.revision = mine;
      this.set({ library: this.stored, instapaper: null, selection: { kind: "all" }, savedFilter: Saved.defaultSavedFilter, sheet: null, senderPage: null });
    });
    this.tell("settings");
    this.updateSettings({ imports: {}, recipients: [], hiddenWords: "", newsletterSenders: "" }, false);
    this.names.clear();
    this.lookAt.clear();
    this.editedAt = {};
    this.importChoice = null;
    this.newsletterTags = null;
    this.newsletterFailed = null;
    this.set({ instapaperNotCopied: {}, readThisVisit: new Set(), received: null, inboxOpen: false, problems: new Map() });
    forgetPlace();
    await forgetFullArticles();
  }

  private tabs: BroadcastChannel | null = null;

  private tell(message: TabMessage) {
    this.tabs?.postMessage(message);
  }

  /** Other tabs of this browser: what they store shows here too, and an account that changes there loads this one again. */
  private followOtherTabs() {
    if (typeof BroadcastChannel === "undefined") return;
    this.tabs = new BroadcastChannel("content-account");
    this.tabs.onmessage = (e: MessageEvent<TabMessage>) => {
      if (this.frozen && e.data !== "changed") return;
      if (e.data === "library") void this.store();
      else if (e.data === "settings") void this.readShared().catch(() => undefined);
      else if (e.data === "leaving") {
        this.frozen = true;
        setTimeout(() => location.reload(), LEAVING_MS);
      } else location.reload();
    };
  }

  /** Signs out of the Content account in this browser; the library stays here, and Instapaper stays connected. */
  async signOutAccount() {
    const key = this.accountKey();
    if (key) void new AccountClient(key).signOut().catch(() => undefined);
    // The feed loader forgets this browser's push address with its key; the browser drops it too (#235).
    void turnOffNotifications(null);
    await this.forgetAccount();
  }

  /** Signs out every other device of the account. Returns false when the server couldn't be reached. */
  async signOutOtherDevices(): Promise<boolean> {
    const key = this.accountKey();
    if (!key) return false;
    return new AccountClient(key).signOutOthers().then(
      () => true,
      () => false,
    );
  }

  private async forgetAccount() {
    // The account first: a sync that is running then stores nothing of it any more.
    await this.setAccount(null);
    await this.forgetSync();
    this.tell("changed");
    this.updateLive();
    // Without an account there is no Inbox to be in.
    this.set({ syncStatus: { kind: "idle" }, inboxOpen: false });
  }

  /**
   * This browser's text for the article at `url`: the full article extracted from its page, or, for an
   * Instapaper article without a web address (a forwarded email: instapaperLinks.ts), Instapaper's text
   * through the feed loader. Null when there is none.
   */
  articleText = async (url: string): Promise<string | null> => {
    const bookmark = instapaperBookmarkId(url);
    if (bookmark !== null) {
      const token = this.state.instapaper?.token;
      const key = this.accountKey();
      return token && key ? instapaperText(token, bookmark, key) : null;
    }
    const known = await cached(url);
    if (known) return known;
    const page = await whenFree(() => fetchViaProxy(url, true), 3);
    // A newsletter's own page is the whole email: extracting would drop parts of it.
    return isNewsletterEmail(url) ? emailIn(page.text) : extractArticle(page.text, page.url);
  };

  /** The text stored in the account for saved item `key` (sharedText.ts); null without an account. */
  storedText = async (key: string): Promise<string | null> => {
    const account = this.accountKey();
    return account ? new AccountClient(account).text(key) : null;
  };

  /** Stores `html` as saved item `key`'s text unless one is there; gives back the one that is stored. */
  storeText = async (key: string, html: string): Promise<string | null> => {
    const account = this.accountKey();
    return account ? new AccountClient(account).storeText(key, html) : null;
  };

  /** Replaces saved item `key`'s text with a fuller one loaded with the user's sign-ins (#467, #468); true when the account took it. */
  replaceText = async (key: string, html: string): Promise<boolean> => {
    const account = this.accountKey();
    return account ? new AccountClient(account).replaceText(key, html) : false;
  };

  /** The saved items whose text was loaded with the user's sign-ins on this visit: once each. */
  private upgraded = new Set<string>();

  /**
   * A saved article loaded through the extension, with the user's own sign-ins (#467, #468): when its
   * text has clearly more than the account's (a paywall's preview stored before), it replaces that one
   * and goes to Instapaper again, as on Android with a site signed in to. The new text, or null when
   * nothing changed. Once per article and visit; nothing without the extension.
   */
  upgradeWithSignIns = async (key: string, url: string): Promise<string | null> => {
    // The page can take long: another account that signs in here meanwhile doesn't get the text.
    const account = this.accountKey();
    if (!extensionPresent() || instapaperBookmarkId(url) !== null || isNewsletterEmail(url) || this.upgraded.has(key)) return null;
    this.upgraded.add(key);
    let own: string | null;
    try {
      const page = await fetchViaExtension(url);
      own = extractArticle(decodeText(page.bytes, page.contentType), page.url);
    } catch {
      return null;
    }
    if (!own || !account || this.accountKey() !== account) return null;
    const client = new AccountClient(account);
    if (!(await upgradeText(own, () => client.text(key), (html) => client.replaceText(key, html))) || this.accountKey() !== account) return null;
    // The reader shows the text at once; Instapaper gets it in the background (it may wait for a sync), as on Android.
    void this.resendInstapaperText(key, own).catch(() => undefined);
    return own;
  };

  /** Sends Instapaper the new text of an article it has (#468), after a sync that is running. */
  private async resendInstapaperText(key: string, content: string): Promise<void> {
    const session = this.state.instapaper;
    if (!session) return;
    await this.instapaperSyncing?.catch(() => undefined);
    await locked("content-instapaper", async () => {
      const goesOn = () => !this.frozen && this.state.instapaper?.token === session.token;
      const account = this.accountKey();
      // With an account only what is in it counts: this browser's own copy may be older (ownNotes).
      const own = account ? emptyServiceSyncState : await this.instapaperState(session);
      const state = (account && notesIn((await loadItemSyncState()).rows, instapaperUserOf(session))) || own;
      const next = await resendText(new InstapaperSync(new InstapaperApi(session.token)), state, key, content);
      const id = next?.rows[key].remoteId;
      if (id === undefined || id === state.rows[key].remoteId || !goesOn()) return;
      const notes = this.instapaperNotes(session, own, goesOn);
      try {
        if (notes instanceof SharedNotes && (await notes.open()) !== null) return;
        notes.note(({ rows, links }) => {
          if (!rows[key] || rows[key].remoteId === id) return;
          // Removed there meanwhile, so it is a new one without the tags, like, progress and highlights: with
          // those of the old one they would look taken off there, and go here too. Now they are sent again.
          rows[key] = { ...rows[key], remoteId: id, liked: false, tags: [], progress: 0 };
          delete links[key];
        });
        await notes.flush();
      } finally {
        if (notes instanceof SharedNotes) await notes.close();
      }
    });
  }

  /** Disconnects Instapaper in this browser, and through the account on its other devices; the Content account stays signed in (#166). */
  async disconnectInstapaper() {
    await this.forgetInstapaper();
    this.set({ instapaperProblem: null });
    this.syncSoon();
  }

  /** Takes in the Instapaper sign-in another device connected or disconnected (sharedInstapaper.ts); stored with the next write. */
  private followSharedInstapaper(action: SharedAction) {
    if (action.kind === "signOut") this.dropInstapaper();
    else if (action.kind === "signIn") {
      // Another Instapaper user: what this browser synced belongs to the old one. The same user's new token keeps it.
      if (!sameUser(this.state.instapaper, action.session)) {
        for (const key of INSTAPAPER_KEYS) this.along.values.set(key, undefined);
        this.set({ instapaperNotCopied: {} });
      }
      this.along.values.set("instapaper", action.session);
      this.along.values.set(INSTAPAPER_FORGET_KEY, undefined);
      this.set({ instapaper: action.session });
    } else return;
    // Other tabs read it from storage.
    void this.store().then(() => this.tell("settings"));
  }

  /** The saved newsletters whose text takeTextsBack kept here on this visit: a second try goes on where the first one stopped. */
  private takenBack = new Set<string>();
  /**
   * The emails go with the account, and so does the text of the saved newsletters: it is kept here first, from
   * the email, or from the account once that is gone. Fails when that didn't work: then they stay there.
   */
  private async takeTextsBack(account: string): Promise<void> {
    const here = new Map(savedOf(this.state.library, this.state.library.feeds.map((f) => f.url)).map((n) => [n.key, n.html]));
    const client = new AccountClient(account);
    for (const { key, url, readingList } of this.state.library.items) {
      if (!readingList || !isNewsletterEmail(url) || this.takenBack.has(`${account} ${key}`)) continue;
      const own = here.get(key) ?? null;
      let text = own !== null && own.length < L.MAX_HTML_LENGTH ? own : null;
      if (!text) {
        const email = await this.loadEmail(url).catch(() => undefined);
        text = email ?? (await whenAllowed(() => client.text(key)));
        // It is there, and couldn't be loaded just now; what is here is only a part of it.
        if (!text && email === undefined) throw new SyncError("server");
        text ??= own;
      }
      if (text) await keepOnlyCopy(url, text);
      this.takenBack.add(`${account} ${key}`);
    }
  }

  /**
   * Deletes everything the account keeps (for every device) and signs out. The library stays in
   * this browser. Returns false when the server couldn't be reached.
   */
  async deleteAccountData(): Promise<boolean> {
    const key = this.accountKey();
    if (key) {
      try {
        await this.takeTextsBack(key);
        await new AccountClient(key).deleteAll();
      } catch {
        return false;
      }
    }
    // As when signing out: else they look on after signing in again, while the new account knows nothing of this browser.
    void turnOffNotifications(null);
    await this.forgetAccount();
    return true;
  }

  private async forgetInstapaper() {
    this.dropInstapaper();
    await this.store();
    this.tell("settings");
  }

  /** Disconnected: what was synced with Instapaper, and its import, are forgotten, also in the account; Saved stays. */
  private dropInstapaper() {
    for (const key of INSTAPAPER_KEYS) this.along.values.set(key, undefined);
    this.along.values.set(INSTAPAPER_FORGET_KEY, true);
    const imports = { ...this.state.settings.imports };
    delete imports[INSTAPAPER_ID];
    this.updateSettings({ imports });
    this.set({ instapaper: null, instapaperNotCopied: {} });
  }

  /** Forgets what was synced, so the next account starts by combining this browser's library with its own. */
  private async forgetSync() {
    await this.forgetSynced().catch(() => undefined);
  }

  /** The same, but rejects when storage refuses: an emptied library must never be compared with what was synced before. */
  private async forgetSynced() {
    this.nothingSynced();
    await locked("content-library", () => forgetSynced());
  }

  private nothingSynced() {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncedVersion = null;
    this.syncedItemsVersion = null;
    this.along.bound = null;
    this.updateSettings({ lastSyncedAt: null }, false);
  }

  private async setInstapaper(session: InstapaperSession) {
    // Saved stays as it is: it is always the library's items.
    this.along.values.set("instapaper", session);
    this.set({ instapaper: session });
    await this.store();
    this.tell("settings");
  }

  // Saved (saved.ts): always the library's items; a connected service syncs them (syncInstapaper).

  /**
   * Saves an article to To read and, with [withSheet] (the browser extension's Save to Content), opens
   * the sheet to file, like, tag and note it at once (#143). The reader and a row's menu save in one
   * tap (2026-11-02), with a message (Undo in the reader, Open from a row). Returns the item's key and
   * what Undo needs, or null.
   */
  saveArticle = (url: string, title: string | null, withSheet = true): { key: string; undo: SaveUndo } | null => {
    let key: string | null = null;
    this.updateLibrary((lib) => {
      const [saved, item] = Saved.saveLink(lib, url, title, Date.now());
      key = item?.key ?? null;
      // A feed article gets its feed's topic, as on Android.
      const out = item ? tagWithFeedTopic(saved, item.key) : saved;
      if (item) this.lastSave = { before: itemOf(lib, item.key) ?? null, made: itemOf(out, item.key) ?? null };
      return out;
    });
    if (withSheet) this.set({ sheet: key ? { kind: "justSaved", key } : null });
    // With the extension (#467): the whole article, loaded with the user's sign-ins, for every device and Instapaper.
    if (key) void this.upgradeWithSignIns(key, url);
    if (key) void this.describe(key);
    return key ? { key, undo: this.lastSave } : null;
  };

  /** What the last saveArticle did, for Remove on the sheet: the item before it (null: not saved then) and after it. */
  private lastSave: SaveUndo = { before: null, made: null };

  /** Remove on the sheet right after saving: takes the save back, as if it was never saved. */
  undoSave = (key: string, save: SaveUndo = this.lastSave) => this.updateLibrary((lib) => undoSave(lib, key, save));

  /** Add link: the sheet asks for the address; nothing is saved until Save. */
  addLink = () => this.set({ sheet: { kind: "new" } });

  /** A saved item's topics (the reader's Topics button, a row's menu), as on Android. */
  openTopics = (key: string) => this.set({ sheet: { kind: "topics", key } });

  /** A saved item's note (the reader's Note button). */
  openNote = (key: string) => this.set({ sheet: { kind: "note", key } });

  closeSheet = () => this.set({ sheet: null });

  /** Saves a new link where the sheet says; its key, or null when it isn't a web address. */
  saveNew = (url: string, choice: SaveChoice): string | null => {
    let key: string | null = null;
    this.updateLibrary((lib) => {
      const [out, item] = saveNew(lib, url, null, Date.now(), choice);
      key = item?.key ?? null;
      return item ? tagWithFeedTopic(out, item.key) : out;
    });
    if (key) void this.describe(key);
    return key;
  };

  /**
   * Fills in what a saved link lacks, as on Android: the page's title, description and picture, read
   * from the page itself. Leaves the item alone when the page can't be read.
   */
  async describe(key: string) {
    const item = itemOf(this.state.library, key);
    // Instapaper's page for an email needs its sign-in: nothing to read there.
    if (!item || !needsDescription(item) || instapaperBookmarkId(item.url) !== null) return;
    const page = await fetchViaProxy(item.url, true).catch(() => null);
    if (!page) return;
    const info = parsePageInfo(page.text, page.url);
    this.updateLibrary((lib) => changeItem(lib, key, (i) => describedBy(i, info)));
  }

  /** Writes what the sheet says about a saved item. */
  organise = (key: string, choice: SaveChoice, opened?: SaveChoice) => this.updateLibrary((lib) => applyChoice(lib, key, choice, opened));

  /** How far a saved article has been read (0 to 1), as the reader reports it; it syncs, also to Instapaper. */
  setProgress = (key: string, progress: number) =>
    this.updateLibrary((lib) => changeItem(lib, key, (i) => (i.readingList && progressChanged(i.progress, progress) ? { ...i, progress } : i)));

  /** A highlight on the article of url (#102); a feed article not saved yet goes to To read with it. */
  addHighlight = (url: string, title: string, highlight: Highlight) => this.updateLibrary((lib) => addHighlight(lib, url, title, highlight, Date.now()));
  setHighlightNote = (key: string, id: string, note: string) => this.updateLibrary((lib) => setHighlightNote(lib, key, id, note));
  removeHighlight = (key: string, id: string) => this.updateLibrary((lib) => removeHighlight(lib, key, id));

  likeItem = (key: string, liked: boolean) => this.updateLibrary((lib) => setLiked(lib, key, liked));
  archiveItem = (key: string, archived: boolean) => this.updateLibrary((lib) => Saved.archiveItem(lib, key, archived));
  /** Into a folder, or To read with null. */
  /** The inbox (#246) in place of the list, or the list again. */
  showInbox = (open: boolean) => {
    this.set({ inboxOpen: open });
    // As on Android: new shares first, also without the live connection.
    if (open) void this.syncIfDue();
  };
  markInboxRead = (key: string, read = true) => this.updateLibrary((lib) => markInboxRead(lib, key, read));
  /** Everything in the inbox read; the keys that were unread, for Undo. */
  markInboxAllRead = (): string[] => {
    const keys = inboxUnreadKeys(this.state.library);
    if (keys.length > 0) this.updateLibrary(markInboxAllRead);
    return keys;
  };
  markInboxUnread = (keys: string[]) => this.updateLibrary((lib) => markInboxUnread(lib, keys));
  /** Mark incoming newsletters as unread; turned off, the ones waiting unread are read (no unread state without it). */
  setNewsletterUnread = (on: boolean) => {
    this.updateSettings({ newsletterUnread: on });
    if (!on) this.markNewslettersRead(this.state.library.items);
  };
  /** An unread newsletter read (opened, or Mark as read); there is no Mark as unread. */
  markNewsletterRead = (key: string) => {
    if (itemOf(this.state.library, key)?.unread) this.updateLibrary((lib) => markNewsletterRead(lib, key));
  };
  /** The unread newsletters among `items` (the list shown) read; their keys, for Undo. */
  markNewslettersRead = (items: Item[]): string[] => {
    const keys = unreadNewsletterKeys(items);
    if (keys.length > 0) this.updateLibrary((lib) => markNewslettersRead(lib, keys));
    return keys;
  };
  /** Undo for markNewslettersRead. */
  undoMarkNewslettersRead = (keys: string[]) => this.updateLibrary((lib) => undoMarkNewslettersRead(lib, keys));
  /** Out of the inbox; the item as it was, for Undo. */
  removeFromInbox = (key: string): Item | undefined => {
    const before = itemOf(this.state.library, key);
    this.updateLibrary((lib) => removeFromInbox(lib, key));
    return before;
  };
  /** Undo for removeFromInbox: back in the inbox as it was. */
  restoreInbox = (item: Item) => this.updateLibrary((lib) => putItem(lib, { ...(itemOf(lib, item.key) ?? item), sharedBy: item.sharedBy }));
  removeItem = (key: string) => this.updateLibrary((lib) => Saved.removeSaved(lib, key));
  /** Undo of a removal from Saved (#263): the item as it was. */
  restoreItem = (item: Item) => this.updateLibrary((lib) => putItem(lib, item));

  /** Folders and tags (Folders and tags). Renaming to another's name joins the two. */
  renameSavedFolder = (from: string, to: string) => {
    this.updateLibrary((lib) => Saved.renameFolder(lib, from, to));
    const tab = this.state.savedFilter.tab;
    if (tab.kind === "folder" && tab.name.toLowerCase() === from.toLowerCase()) this.set({ savedFilter: { ...this.state.savedFilter, tab: { kind: "folder", name: to.trim() } } });
  };
  /** Its articles go to the Archive. */
  removeSavedFolder = (name: string) => this.updateLibrary((lib) => Saved.removeFolder(lib, name));
  renameSavedTag = (from: string, to: string) => this.updateLibrary((lib) => renameTag(lib, from, to));
  removeSavedTag = (name: string) => this.updateLibrary((lib) => Saved.removeTag(lib, name));

  private instapaperSyncing: Promise<void> | null = null;

  /**
   * Syncs Saved with Instapaper when signed in (serviceSync.ts), as the Android app does: what changed
   * there comes in, what changed here goes there. Runs after each sync with the Reader account. A
   * token Instapaper no longer accepts signs the user out, so they can sign in again.
   */
  private syncInstapaper(): Promise<void> {
    if (this.instapaperSyncing) return this.instapaperSyncing;
    this.instapaperSyncing = locked("content-instapaper", async () => {
      if (this.frozen || !this.state.instapaper) return;
      // What other tabs changed or synced meanwhile.
      await this.flush();
      await this.readShared();
      const session = this.state.instapaper;
      if (!session) return;
      await this.libraryLoaded;
      const own = await this.ownNotes(session);
      this.set({ instapaperBusy: true });
      const service = new InstapaperSync(new InstapaperApi(session.token));
      // Disconnected, or another account came here, while this waits for an answer: it stops, so
      // nothing goes from one account's library into the other's, or is removed at Instapaper.
      const emptied = this.emptied;
      const goesOn = () => !this.frozen && this.emptied === emptied && this.state.instapaper?.token === session.token;
      const notes = this.instapaperNotes(session, own, goesOn);
      try {
        let problem: string | null;
        try {
          if (notes instanceof SharedNotes) {
            const wait = await notes.open();
            // Another device does it now, and saves what it takes in: this one goes on after it.
            if (wait !== null) return this.syncAfter(wait);
          }
          problem = await this.instapaperRound(service, notes, goesOn);
        } finally {
          if (notes instanceof SharedNotes) await notes.close();
        }
        if (!goesOn()) return;
        // Another device went on, or may have: the rest goes after it.
        if (problem === "stopped") return this.syncAfter(MAX_WAIT_MS);
        this.showNotCopied(notes.notes.links);
        // This browser's own copy, for when it is signed out of the account.
        await this.storeInstapaperNotes(notes.notes, session).catch(() => undefined);
        if (problem === "auth") await this.disconnectInstapaper();
        this.set({ instapaperProblem: problem });
      } finally {
        this.set({ instapaperBusy: false });
      }
    }).finally(() => (this.instapaperSyncing = null));
    return this.instapaperSyncing;
  }

  /** The import or the sync, and then the highlights; what went wrong, or null. */
  private async instapaperRound(service: InstapaperSync, notes: Keeper, goesOn: () => boolean): Promise<string | null> {
    const update = this.instapaperUpdate(goesOn);
    if (!this.state.settings.imports[INSTAPAPER_ID]) {
      let count = 0;
      let everything = true;
      // Just connected: the user says first whether to import what Instapaper has (#251). Not when
      // another device of the account did.
      if (Object.keys(notes.notes.rows).length === 0 && notes.notes.cursor === null) {
        const choice = this.importChoice;
        this.importChoice = null;
        if (choice === null) {
          this.set({ instapaperImportChoice: true });
          return null;
        }
        everything = choice;
        const imported = await importService(service, emptyServiceSyncState, everything, update, Date.now(), notes);
        if (imported.problem || !goesOn()) return imported.problem;
        count = imported.imported ?? 0;
      }
      this.updateSettings({ imports: { ...this.state.settings.imports, [INSTAPAPER_ID]: { at: Date.now(), count, everything } } });
    }
    const { problem, partly } = await syncService(
      service,
      emptyServiceSyncState,
      update,
      Date.now(),
      { ...this.editedAt },
      new Set(),
      // The one text every device shows for a saved article (sharedText.ts), so Instapaper shows it too (#247).
      (item) =>
        resolveText(
          true,
          () => this.storedText(item.key),
          () => this.articleText(item.url),
          (own) => (goesOn() ? this.storeText(item.key, own) : Promise.resolve(null)),
        ).then((text) => (text && isNewsletterEmail(item.url) ? (extractArticle(text, item.url) ?? text) : text)),
      this.state.settings.newsletterUnread,
      notes,
    );
    if ((problem && !partly) || !goesOn()) return problem;
    // Highlights always sync too (#164, #251): there is nothing to choose.
    const look = new Set(this.lookAt);
    this.lookAt.clear();
    return (await copyHighlights(service, INSTAPAPER_ID, notes, Date.now(), look)) ?? problem;
  }

  private instapaperUpdate = (goesOn: () => boolean) => (change: (lib: L.Library) => L.Library) => {
    if (!goesOn()) throw new ServiceSyncError("stopped");
    this.updateLibrary(change, "service");
    return this.state.library;
  };

  /** What was last seen at Instapaper: in the account, for all its devices, or without one in this browser. */
  private instapaperNotes(session: InstapaperSession, own: ServiceSyncState, goesOn: () => boolean): Keeper {
    const update = this.instapaperUpdate(goesOn);
    const key = this.accountKey();
    if (!key) return new OwnNotes(own, update, (notes) => (goesOn() ? this.storeInstapaperNotes(notes, session) : Promise.resolve()));
    let keep: (state: ItemSyncState) => Promise<void> = async () => undefined;
    return new SharedNotes({
      target: new AccountClient(key),
      user: instapaperUserOf(session),
      own,
      update,
      tidy: (lib) => tidied(lib),
      items: (run) =>
        locked("content-sync", async () => {
          await this.keepSynced(key);
          // Disconnected in another tab: what it had the account forget must not be put back.
          await this.readShared();
          if (!goesOn()) throw new ServiceSyncError("stopped");
          const state = await loadItemSyncState();
          keep = this.itemsKeeper(key, state);
          return run(state);
        }),
      keep: (state) => keep(state),
    });
  }

  private storeInstapaperNotes(notes: ServiceNotes, session: InstapaperSession): Promise<void> {
    return this.storeAlong({
      [INSTAPAPER_SYNC_KEY]: { cursor: notes.cursor, rows: structuredClone(notes.rows), user: instapaperUserOf(session) },
      [INSTAPAPER_HIGHLIGHTS_KEY]: structuredClone(notes.links),
    });
  }

  /** Syncs again after another device's turn with Instapaper. */
  private syncAfter(wait: number) {
    if (this.toldTimer) clearTimeout(this.toldTimer);
    this.toldTimer = setTimeout(() => void this.sync(), wait);
  }

  private showNotCopied(links: Record<string, Record<string, HighlightLink>>) {
    const out: Record<string, string[]> = {};
    for (const [key, byId] of Object.entries(links)) {
      const refused = [...notCopied(byId)];
      if (refused.length > 0) out[key] = refused;
    }
    this.set({ instapaperNotCopied: out });
  }

  /** Saved items whose highlights are looked up at Instapaper on the next sync (opened in the reader). */
  private lookAt = new Set<string>();

  /** A saved article opened (#164): its highlights in Instapaper are looked up now, so ones made there come in. */
  lookAtHighlights = (key: string) => {
    if (!this.state.instapaper) return;
    this.lookAt.add(key);
    void this.sync();
  };

  /** The answer to "Import from Instapaper?", for the sync it starts; null until asked. */
  private importChoice: boolean | null = null;

  /** Just connected Instapaper (#251): import what it has, once (everything), or not. Either way, everything syncs from then on. */
  chooseInstapaperImport = (everything: boolean) => {
    this.importChoice = everything;
    this.set({ instapaperImportChoice: false });
    void this.sync();
  };

  /** When each saved item last changed here, by key (kept for this visit). */
  private editedAt: Record<string, number> = {};

  /**
   * What was last synced with Instapaper, for this sign-in's user. Another tab's sync can still store
   * what it had with the user before: taken for this one's, every article not at the new user would
   * count as removed there and leave the library. A state from before it had a user counts as this one's.
   */
  private async instapaperState(session: InstapaperSession): Promise<ServiceSyncState> {
    const [state, links] = await Promise.all([
      load<ServiceSyncState & { user?: string }>(INSTAPAPER_SYNC_KEY).catch(() => undefined),
      load<Record<string, Record<string, HighlightLink>>>(INSTAPAPER_HIGHLIGHTS_KEY).catch(() => undefined),
    ]);
    if (!state || (state.user !== undefined && state.user !== instapaperUserOf(session))) return emptyServiceSyncState;
    // Keys from before #253 follow the items (joinDuplicateItems).
    return { cursor: state.cursor ?? null, rows: rekeyed(state.rows ?? {}), links: rekeyed(links ?? {}) };
  }

  /**
   * instapaperState for a sync. In an account without the record of an import, Instapaper was disconnected
   * on another device, and maybe connected again, while this one slept: what it still knew is of the old
   * connection. Taken for the new one's, every article that left Saved in between would be removed at Instapaper.
   */
  private async ownNotes(session: InstapaperSession): Promise<ServiceSyncState> {
    const own = await this.instapaperState(session);
    if (!this.accountKey() || this.state.settings.imports[INSTAPAPER_ID] || (own.cursor === null && Object.keys(own.rows).length === 0)) return own;
    await this.storeAlong({ [INSTAPAPER_SYNC_KEY]: undefined, [INSTAPAPER_HIGHLIGHTS_KEY]: undefined });
    return emptyServiceSyncState;
  }

  // Sync with the Reader account, the same way as the Android app (docs/sync.md).

  /**
   * Syncs now; asked while a sync runs, it runs once more right after, so no change waits. Without
   * `withInstapaper` only the account (syncTold). Instapaper follows a sync of the account that worked:
   * what it is told must be known to the other devices first, or they take it for a change made there.
   */
  sync(withInstapaper = true): Promise<void> {
    this.instapaperToo ||= withInstapaper;
    if (this.syncing) {
      this.syncAgain = true;
      return this.syncing;
    }
    let accountDone!: () => void;
    this.accountSynced = new Promise((resolve) => (accountDone = resolve));
    this.syncing = (async () => {
      do {
        this.syncAgain = false;
        const instapaper = this.instapaperToo;
        this.instapaperToo = false;
        await this.syncOnce();
        accountDone();
        if (instapaper && !this.accountFailed()) await this.syncInstapaper().catch(() => undefined);
      } while (this.syncAgain);
    })().finally(() => {
      accountDone();
      this.syncing = null;
    });
    return this.syncing;
  }

  private instapaperToo = false;

  /**
   * Whether the last sync of the account went wrong. Also when the account signed this browser out: what
   * was seen at Instapaper is in the account, so Instapaper waits until it is signed in (or out) again.
   */
  accountFailed(status: SyncStatus = this.state.syncStatus): boolean {
    return this.accountKey() !== null && status.kind === "failed";
  }

  /** The account's part of a sync (#269): starts one if none runs, and ends without waiting for Instapaper. */
  private syncAccount(): Promise<void> {
    void this.sync();
    return this.accountSynced;
  }

  private accountSynced: Promise<void> = Promise.resolve();

  /** The key the account last refused (signed out on another device), until a sync with it works. */
  private refusedKey: string | null = null;

  /** One tab at a time: two would save each other's half of a sync as the base for the next. */
  private syncOnce(): Promise<void> {
    const key = this.accountKey();
    if (!key || this.frozen) return Promise.resolve();
    // Signed out on another device: it stays that while it is tried again, with the form to sign in.
    if (this.refusedKey !== key) this.set({ syncStatus: { kind: "syncing" } });
    return locked("content-sync", () => this.syncAccountOnce());
  }

  /**
   * Stores what a sync took in together with what it was based on: apart, a page closed or a write that
   * fails in between looks like a change made here next time. Nothing is awaited before both are set.
   */
  private async keepSynced(key: string, values: Record<string, unknown> = {}, rows: Map<string, ItemRow | null> = new Map()) {
    // Signed out, or in to another account, in this tab or another: nothing of this sync is for that one.
    if (this.accountKey() !== key) throw new SyncError("signedOut");
    const bound = this.along.bound?.key === key ? this.along.bound : { key, values: new Map<string, unknown>(), rows: new Map<string, ItemRow | null>() };
    for (const [k, value] of Object.entries(values)) bound.values.set(k, value);
    rows.forEach((row, k) => bound.rows.set(k, row));
    this.along.bound = bound;
    try {
      // A save that failed before is tried again: else no sync would work until a setting changes.
      await this.settingsStored.catch(() => this.storeSettings());
      await this.flush();
    } catch {
      throw new SyncError("storage");
    }
    if (this.accountKey() !== key || this.signedInElsewhere === key) throw new SyncError("signedOut");
  }

  /** Stores what was synced of the items, from [last] on: only the rows that changed. */
  private itemsKeeper(key: string, last: ItemSyncState): (state: ItemSyncState) => Promise<void> {
    let previous = { ...last, rows: { ...last.rows } };
    return (state) => {
      const rows = itemChangesBetween(previous, state);
      previous = { ...state, rows: { ...state.rows } };
      this.syncedItemsVersion = state.version;
      return this.keepSynced(key, { itemsVersion: state.version }, rows);
    };
  }

  /** Removes from the account what it knew of an Instapaper that was disconnected; what another device writes meanwhile stays. */
  private async forgetNotes(client: AccountClient, state: ItemSyncState): Promise<ItemSyncState> {
    const rows = { ...state.rows };
    const gone: ItemChange[] = Object.values(rows).flatMap((row) => (row.key.startsWith(NOTES) && row.data ? [{ key: row.key, baseVersion: row.version, data: null }] : []));
    for (const batch of batches(gone)) for (const key of Object.keys((await client.writeItems(batch, { quiet: true })).saved)) delete rows[key];
    return { ...state, rows };
  }

  private async syncAccountOnce(): Promise<void> {
    const key = this.accountKey();
    if (!key) return;
    try {
      // What other tabs changed or synced meanwhile.
      await this.keepSynced(key);
      await this.readShared();
      const client = new AccountClient(key);
      const account = lastAccountOf({ key, email: null }).id;
      let saved = await load<S.SyncBase>("syncBase");
      // Synced with another account: it would make this one's library look removed here.
      if (saved?.account && saved.account !== account) {
        await this.forgetSynced();
        saved = undefined;
      }
      if (typeof saved?.text === "string") saved = S.withoutNew(saved, SS.KNOWN_NAMES);
      let newFeeds = false;
      const topicChanges: [L.Folder[], L.Folder[]][] = [];
      let instapaper: SharedAction = { kind: "none" };
      const keepBase = (base: S.SyncBase) => this.keepSynced(key, { syncBase: { ...base, account, names: SS.KNOWN_NAMES } });
      const next = await S.syncRound(
        client,
        typeof saved?.text === "string" ? saved : null,
        (base, remote) => {
          // Signed out while the document loaded.
          if (this.accountKey() !== key) throw new SyncError("signedOut");
          // Merged with the library as it is right now, so changes made while the document loaded count.
          const current = this.state.library;
          const session = this.state.instapaper;
          const token = localShared(session, base?.settings?.[SS.INSTAPAPER_TOKEN]);
          const local = { ...S.localDocument(current), settings: SS.syncedSettings(this.state.settings, base?.settings, token) };
          const merged = remote ? S.merge(base, local, remote) : local;
          const leaving = savedInGone(current, merged.feeds);
          if (leaving.some((n) => !this.keptTexts.has(`${key} ${n.key}`) && !this.keptHere.has(`${key} ${n.key}`))) throw new KeepFirst(leaving);
          newFeeds ||= S.hasNewFeeds(current, merged);
          if (base) topicChanges.push([base.folders, merged.folders]);
          this.updateLibrary((lib) => S.apply(base ? followTopics(lib, base.folders, merged.folders) : lib, merged), "account", false);
          instapaper = sharedAction(session, merged.settings[SS.INSTAPAPER_TOKEN]);
          this.updateSettings(SS.applySynced(this.state.settings, merged.settings, instapaper.kind === "signIn"), false);
          return merged;
        },
        async (base) => {
          this.followSharedInstapaper(instapaper);
          instapaper = { kind: "none" };
          await keepBase(base);
        },
      );
      if (this.accountKey() !== key) return;
      // Connected or disconnected on another device: the same here (docs/instapaper.md).
      this.followSharedInstapaper(instapaper);
      await keepBase(next);
      this.syncedVersion = next.version;
      // Then the reading list, Bookmarks and read marks, one row per item (#106).
      let items = await loadItemSyncState();
      const keepItems = this.itemsKeeper(key, items);
      const update = (change: (lib: L.Library) => L.Library) => {
        if (this.accountKey() !== key) throw new SyncError("signedOut");
        this.updateLibrary(change, "account", false);
        return this.state.library;
      };
      items = await syncItems(client, items, Date.now(), update, keepItems, becameOf(topicChanges));
      await keepItems(items);
      if (await load(INSTAPAPER_FORGET_KEY)) {
        items = await this.forgetNotes(client, items);
        await Promise.all([keepItems(items), this.storeAlong({ [INSTAPAPER_FORGET_KEY]: undefined })]);
      }
      // Both are in now: tags only on articles get their place in the list.
      // The articles follow the tags removed or renamed elsewhere, also those that got one here since
      // (a tag made again here meanwhile is in the list, and stays).
      this.updateLibrary((lib) => topicChanges.reduce((l, [before, after]) => followTopics(l, before, [...after, ...l.folders]), lib), "account");
      await this.takeInShared(client, async () => {
        items = await syncItems(client, items, Date.now(), update, keepItems);
        await keepItems(items);
      });
      await this.keepNewsletters(client);
      void this.keepNewsletterTexts(savedLately(this.state.library, Date.now()));
      this.updateSettings({ lastSyncedAt: Date.now() }, false);
      this.refusedKey = null;
      this.set({ syncStatus: { kind: "idle" } });
      if (newFeeds) void this.refresh(false);
    } catch (e) {
      // Nothing was merged yet: once their text is kept, the sync starts again.
      if (e instanceof KeepFirst && (await this.keepBeforeGone(e.newsletters))) return this.syncAccountOnce();
      // Signed out meanwhile: the problem was the old account's.
      if (this.accountKey() !== key) return this.set({ syncStatus: { kind: "idle" } });
      const problem = e instanceof SyncError ? e.problem : "storage";
      if (problem === "signedOut") this.refusedKey = key;
      this.set({ syncStatus: { kind: "failed", problem: this.refusedKey === key && problem !== "storage" ? "signedOut" : problem } });
    }
  }
}

/** Thrown before a merge that takes away the emails of saved newsletters: their text is kept first. */
class KeepFirst extends Error {
  readonly newsletters: KeptNewsletter[];
  constructor(newsletters: KeptNewsletter[]) {
    super("keep first");
    this.newsletters = newsletters;
  }
}

/** What holds for every library (updateLibrary). */
function tidied(lib: L.Library, tagsToo = true): L.Library {
  const joined = joinDuplicateItems(Saved.foldersToTags(lib));
  return L.feedFoldersToTags(tagsToo ? topicsForTags(joined) : joined);
}

/** The settings as stored, with the defaults for what an older version didn't have. */
/** The page a feed's icon comes from: its site, else where the feed itself is (as Android's SiteIcon). */
function siteOfFeed(feed: L.Feed): string | null {
  if (feed.siteUrl || codeOfFeed(feed.url)) return feed.siteUrl;
  return /^https?:\/\//.test(feed.url) && URL.canParse(feed.url) ? `${new URL(feed.url).origin}/` : null;
}

/** When this browser last synced: beside the settings, which held it before (6.21.2 and older). */
const LAST_SYNCED_KEY = "lastSyncedAt";

function settingsOf(stored: Partial<Settings> | undefined, lastSyncedAt?: number | null): Settings {
  return {
    ...defaultSettings,
    ...stored,
    lastSyncedAt: lastSyncedAt === undefined ? (stored?.lastSyncedAt ?? null) : lastSyncedAt,
    readerStyle: readerStyleOf(stored?.readerStyle),
    imports: stored?.imports ?? {},
    recipients: Array.isArray(stored?.recipients) ? stored.recipients : [],
    // Named for its dot in 6.12.0: read once from there.
    newsletterUnread: stored?.newsletterUnread ?? (stored as { newsletterDot?: boolean } | undefined)?.newsletterDot === true,
  };
}

function instapaperOf(stored: InstapaperSession | undefined): InstapaperSession | null {
  return stored?.token ? { token: stored.token, userId: stored.userId ?? null, username: stored.username ?? "" } : null;
}

function sameValues(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

function size(link: HTMLLinkElement): number {
  return Number((link.getAttribute("sizes") ?? "").split("x")[0]) || (link.rel.includes("apple-touch-icon") ? 180 : 16);
}

export const app = new AppStore();

export function useApp(): State {
  return useSyncExternalStore(app.subscribe, app.get);
}

/** Only the settings: what uses this doesn't draw again when something else changes (the rows of a long list). */
export function useSettings(): State["settings"] {
  return useSyncExternalStore(app.subscribe, () => app.get().settings);
}
