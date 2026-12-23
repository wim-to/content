/**
 * Instapaper (API v2) in the web app: sign-in and the calls. Instapaper's API doesn't allow calls from
 * a browser, so everything goes through the feed loader Worker (worker/src/instapaper.ts), which also
 * holds the client secret. The access token never expires; it lives in this browser only. Signing in
 * also gives this browser the key to the user's Reader account (account.ts), which syncs the library.
 */

import { INSTAPAPER_CLIENT_ID, INSTAPAPER_REDIRECT_URI, PROXY_URL } from "./config";

export const AUTHORIZE_URL = "https://www.instapaper.com/oauth2/authorize";
export const CALLBACK_PATH = "/instapaper/callback";

export interface Tag {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export interface Bookmark {
  id: number;
  url: string | null;
  title: string | null;
  description: string | null;
  image: string | null;
  liked: boolean;
  archived: boolean;
  /** When it was saved, as a Unix timestamp (seconds). */
  time: number;
  folder_id: number | null;
  tags: Tag[];
  /** How far it was read (API v2), when Instapaper sends it. */
  progress?: { percentage?: number; timestamp?: number } | null;
  /** Set for private content (a forwarded email, an uploaded file): where it came from. */
  private_source?: string | null;
}

/** A `since` page: what changed and what was deleted since a time. */
export interface ChangesPage {
  bookmarks: Bookmark[];
  deleted_ids: number[];
}

/** A highlight on a bookmark (#164). */
export interface InstapaperHighlight {
  id: number;
  text: string;
  note?: string;
  position?: number;
  /** When it was made, in seconds. */
  time?: number;
}

export interface Folder {
  id: number;
  title: string;
  slug: string;
  position: number;
  public: boolean;
  count: number;
}

export interface Session {
  token: string;
  userId: number | null;
  username: string;
}

/** Which list of bookmarks: Unread ("home"), the archive, the liked ones, one folder or one tag. */
export type View = { kind: "home" | "archive" | "liked" } | { kind: "folder"; id: number } | { kind: "tag"; name: string };

export type Problem = "auth" | "notApproved" | "rateLimit" | "offline" | "server" | "invalid";

export class InstapaperError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem);
    this.problem = problem;
  }
}

function problemOf(status: number): Problem {
  if (status === 401) return "auth";
  if (status === 403) return "notApproved";
  if (status === 429) return "rateLimit";
  if (status >= 400 && status < 500) return "invalid";
  return "server";
}

// Sign-in

export function newState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Instapaper's sign-in page. `state` comes back unchanged and proves the answer is for this sign-in. */
export function authorizeUrl(state: string, clientId = INSTAPAPER_CLIENT_ID, redirectUri = INSTAPAPER_REDIRECT_URI): string {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", state }).toString();
  return url.toString();
}

export type Callback = { kind: "code"; code: string; state: string } | { kind: "denied" } | { kind: "invalid" };

/** What Instapaper put in the address when it sent the user back. */
export function parseCallback(search: string): Callback {
  const params = new URLSearchParams(search);
  if (params.get("error")) return { kind: "denied" };
  const code = params.get("code");
  const state = params.get("state");
  return code && state ? { kind: "code", code, state } : { kind: "invalid" };
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
/** Longer than the feed loader waits for Instapaper itself. Without a limit one that never answers holds up the account's sync too. */
const TIMEOUT_MS = 60_000;
const browserFetch: Fetch = (input, init) => fetch(input, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init });

/**
 * The text of an Instapaper article without a web address (a forwarded email: instapaperLinks.ts),
 * from Instapaper's parser through the feed loader, which adds Content's Instaparser key. Null when
 * there is none: offline, the month's free credits used up (402) or no text to give; the reader then
 * offers to open it in Instapaper. Asked once per article: the text is then stored in the account.
 * The feed loader only answers someone signed in to Content ([accountKey], sent as X-Content-Key),
 * so its Instaparser credits can't be spent by outsiders.
 */
export async function instapaperText(token: string, bookmarkId: number, accountKey: string, doFetch: Fetch = browserFetch, proxy = PROXY_URL): Promise<string | null> {
  try {
    const response = await doFetch(`${proxy}/instapaper/text`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "X-Content-Key": accountKey, "Content-Type": "application/json" },
      body: JSON.stringify({ id: bookmarkId }),
    });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as { html?: unknown } | null;
    return typeof body?.html === "string" && body.html.trim() ? body.html : null;
  } catch {
    return null;
  }
}

/** Swaps the one-time code for an access token, through the Worker (it adds the client secret). */
export async function exchangeCode(code: string, doFetch: Fetch = browserFetch, proxy = PROXY_URL): Promise<Session> {
  let response: Response;
  try {
    response = await doFetch(`${proxy}/instapaper/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
  } catch {
    throw new InstapaperError("offline");
  }
  if (!response.ok) throw new InstapaperError(response.status === 400 ? "invalid" : "server");
  const body = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    user?: { id?: unknown; username?: unknown };
  } | null;
  if (!body || typeof body.access_token !== "string" || !body.access_token) throw new InstapaperError("server");
  return {
    token: body.access_token,
    userId: typeof body.user?.id === "number" ? body.user.id : null,
    username: typeof body.user?.username === "string" ? body.user.username : "",
  };
}

// The calls

export interface Page {
  bookmarks: Bookmark[];
  total: number;
}

export class InstapaperApi {
  private readonly token: string;
  private readonly doFetch: Fetch;
  private readonly base: string;
  /** When Instapaper last answered, by the server's clock (milliseconds), or null: this device's may be wrong. */
  answeredAt: number | null = null;

  constructor(token: string, doFetch: Fetch = browserFetch, proxy = PROXY_URL) {
    this.token = token;
    this.doFetch = doFetch;
    this.base = `${proxy}/instapaper/api`;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.doFetch(this.base + path, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new InstapaperError("offline");
    }
    this.answeredAt = Date.parse(response.headers.get("Date") ?? "") || null;
    if (!response.ok) throw new InstapaperError(problemOf(response.status));
    const text = await response.text().catch(() => {
      throw new InstapaperError("offline");
    });
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new InstapaperError("server");
    }
  }

  list(view: View, offset = 0, limit = 25): Promise<Page> {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (view.kind === "folder") {
      query.set("section", "folder");
      query.set("folder_id", String(view.id));
    } else if (view.kind === "tag") {
      query.set("section", "tag");
      query.set("tag", view.name);
    } else {
      query.set("section", view.kind);
    }
    return this.call("GET", `/bookmarks?${query}`);
  }

  /** Every bookmark changed (and every id deleted) since [since], in seconds, a page at a time. */
  changesSince(since: number, offset = 0, limit = 500): Promise<ChangesPage> {
    const query = new URLSearchParams({ since: String(Math.max(1, since)), limit: String(limit), offset: String(offset) });
    return this.call<Partial<ChangesPage>>("GET", `/bookmarks?${query}`).then((page) => ({
      bookmarks: Array.isArray(page?.bookmarks) ? page.bookmarks : [],
      deleted_ids: Array.isArray(page?.deleted_ids) ? page.deleted_ids.filter((id) => typeof id === "number") : [],
    }));
  }

  /** A bookmark's title and reading progress (each only when given). */
  updateBookmark(id: number, change: { title?: string; progress?: number; at: number }): Promise<Bookmark> {
    return this.call("POST", `/bookmarks/${id}`, {
      ...(change.title !== undefined ? { title: change.title } : {}),
      ...(change.progress !== undefined ? { progress: { percentage: change.progress, timestamp: change.at } } : {}),
    });
  }

  /** Saving an address the account already has doesn't duplicate it; Instapaper moves it back to the top. */
  /**
   * Saves `url`; with `content`, Content's HTML for it, which Instapaper shows instead of fetching the
   * page (#247). Saving one Instapaper already has updates it with what is sent (its text, #468) and
   * brings it to the top of its list; `archived` then keeps it where it is.
   */
  save(url: string, title?: string, content?: string, archived?: boolean): Promise<Bookmark> {
    return this.call("POST", "/bookmarks", { url, ...(title ? { title } : {}), ...(content ? { content } : {}), ...(archived !== undefined ? { archived } : {}) });
  }

  /** To the archive, back to Unread ("home"), or into a folder. */
  move(id: number, to: "archive" | "home" | number): Promise<Bookmark> {
    return this.call("POST", `/bookmarks/${id}/move`, { section: String(to) });
  }

  like(id: number, liked: boolean): Promise<Bookmark> {
    return this.call(liked ? "POST" : "DELETE", `/bookmarks/${id}/like`);
  }

  async remove(id: number): Promise<void> {
    await this.call("DELETE", `/bookmarks/${id}`);
  }

  /** A bookmark's highlights (#164), bare or wrapped as {"highlights": [...]}. */
  async highlights(bookmarkId: number): Promise<InstapaperHighlight[]> {
    const answer = await this.call<InstapaperHighlight[] | { highlights?: InstapaperHighlight[] }>("GET", `/bookmarks/${bookmarkId}/highlights`);
    const list = Array.isArray(answer) ? answer : answer?.highlights;
    // Not an empty list: that would mean every highlight was deleted there.
    if (!Array.isArray(list)) throw new InstapaperError("server");
    return list.filter((h) => typeof h?.id === "number" && h.text?.trim());
  }

  /** Makes a highlight of the position-th occurrence (from 0) of text; 403 when a free account used its five a month. */
  addHighlight(bookmarkId: number, text: string, note: string, position: number): Promise<InstapaperHighlight> {
    return this.call("POST", `/bookmarks/${bookmarkId}/highlights`, { text, ...(note.trim() ? { note } : {}), position });
  }

  async deleteHighlight(id: number): Promise<void> {
    await this.call("DELETE", `/highlights/${id}`);
  }

  /** Tags to add (by name, created if new) and tags to remove (by id). Returns the bookmark's tags afterwards. */
  async setTags(id: number, add: string[], removeIds: number[]): Promise<Tag[]> {
    const answer = await this.call<{ tags?: Tag[] }>("POST", `/bookmarks/${id}/tags`, {
      add_tags: add.map((name) => ({ name })),
      remove_tags: removeIds.map((tagId) => ({ id: tagId })),
    });
    return answer?.tags ?? [];
  }

  async folders(): Promise<Folder[]> {
    const answer = await this.call<{ folders?: Folder[] }>("GET", "/folders");
    return [...(answer?.folders ?? [])].sort((a, b) => a.position - b.position);
  }

  createFolder(title: string): Promise<Folder> {
    return this.call("POST", "/folders", { title });
  }

  async deleteFolder(id: number): Promise<void> {
    await this.call("DELETE", `/folders/${id}`);
  }

  /** Positions start at 1. Folders left out keep theirs. Returns every folder in the new order. */
  async reorderFolders(order: { folder_id: number; position: number }[]): Promise<Folder[]> {
    const answer = await this.call<{ folders?: Folder[] }>("POST", "/folders/reorder", { order });
    return [...(answer?.folders ?? [])].sort((a, b) => a.position - b.position);
  }

  async tags(): Promise<Tag[]> {
    const answer = await this.call<{ tags?: Tag[] }>("GET", "/tags");
    return answer?.tags ?? [];
  }

  createTag(name: string): Promise<Tag> {
    return this.call("POST", "/tags", { name });
  }

  renameTag(id: number, name: string): Promise<Tag> {
    return this.call("POST", `/tags/${id}`, { name });
  }
}

/** The new order after moving the folder at `index` by `delta`, as positions for reorderFolders. */
export function reorderedPositions(folders: Folder[], index: number, delta: number): { folder_id: number; position: number }[] | null {
  const target = index + delta;
  if (index < 0 || index >= folders.length || target < 0 || target >= folders.length) return null;
  const next = [...folders];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next.map((f, i) => ({ folder_id: f.id, position: i + 1 }));
}
