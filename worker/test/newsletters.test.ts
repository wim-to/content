import { describe, expect, it, vi } from "vitest";
import { Account, accountIdOf, addDeviceKey, type Storage } from "../src/account";
import { checkTarget, handle, type Env } from "../src/index";
import { pruneInbox, BACKFILL_PER_LOAD, KEEP, KEEP_DAYS, MAX_FEED_BYTES, MAX_HTML_CHARS, MAX_INBOX_TOTAL_BYTES, MAX_OLD_ADDRESSES, OLD_ADDRESS_DAYS, NewsletterInbox, addressOf, atomEntry, atomFeed, emailToken, emailUrlOf, cleanTagHash, codeOf, emailOf, feedToken, guessSite, newCode, receiveEmail, senderSite, textAsHtml, unsubscribeAnswer, unsubscribeLinkOf, unsubscribeOf, type IncomingEmail, type NewsletterEmail } from "../src/newsletters";

const APP = "https://app.example";
const MASTER = "a-test-master-key-of-at-least-32-characters";
const DAY = 24 * 60 * 60 * 1000;

/** A tag as the apps send it: the SHA-256 of its id. */
const TECH = "a".repeat(64);

class MemoryStorage implements Storage {
  readonly map = new Map<string, unknown>();
  async get<T>(key: string) {
    return this.map.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T) {
    this.map.set(key, structuredClone(value));
  }
  async delete(key: string) {
    return this.map.delete(key);
  }
  async list<T>({ prefix, start, limit }: { prefix: string; start?: string; limit?: number }) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix) && (start === undefined || k >= start)).sort();
    return new Map(keys.slice(0, limit ?? keys.length).map((k) => [k, this.map.get(k) as T]));
  }
  async deleteAll() {
    this.map.clear();
  }
}

/** Durable Objects in memory: one Account per name, as Cloudflare would keep them. */
function accounts(newsletterAddress: string | undefined = "news@in.example.org") {
  const objects = new Map<string, { account: Account; storage: MemoryStorage }>();
  const namespace = {
    idFromName: (name: string) => name,
    get: (id: string) => {
      if (!objects.has(id)) {
        const storage = new MemoryStorage();
        const state = { storage, getWebSockets: () => [], getTags: () => [] } as unknown as DurableObjectState;
        objects.set(id, { account: new Account(state, env), storage });
      }
      const { account } = objects.get(id)!;
      return { fetch: (input: string, init?: RequestInit) => account.fetch(new Request(input, init)) };
    },
  } as unknown as DurableObjectNamespace;
  const env: Env = { ALLOWED_ORIGINS: APP, ACCOUNTS: namespace, ACCOUNT_KEY: MASTER, NEWSLETTER_ADDRESS: newsletterAddress };
  return { env, objects };
}

async function signIn(env: Env, userId = 42): Promise<string> {
  return (await addDeviceKey(env, await accountIdOf(MASTER, "email", userId)))!;
}

function call(env: Env, method: string, path: string, key: string | null, body?: unknown) {
  return handle(
    new Request("https://worker.example" + path, {
      method,
      headers: { Origin: APP, ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    async () => new Response("unused", { status: 500 }),
  );
}

/** A plain email as Email Routing hands it over. */
function rawEmail({ subject = "Issue 12", from = '"The Weekly" <hello@weekly.example>', html = "<p>Hello <b>reader</b></p>", text = "", attachment = false } = {}): string {
  const boundary = "b1";
  const parts = [
    html ? `--${boundary}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${html}\r\n` : "",
    text ? `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n` : "",
    attachment ? `--${boundary}\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="a.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n` : "",
  ].join("");
  return `From: ${from}\r\nTo: news+abc@in.example.org\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n${parts}--${boundary}--\r\n`;
}

function message(to: string, raw: string) {
  const bytes = new TextEncoder().encode(raw);
  const out: { rejected: string | null } & IncomingEmail = {
    to,
    rawSize: bytes.byteLength,
    raw: new Response(bytes).body!,
    rejected: null,
    setReject(reason: string) {
      out.rejected = reason;
    },
  };
  return out;
}

/** A page of the feed with these emails, each linking to [link] or its page under the feed. */
const feedOf = (feedUrl: string, emails: NewsletterEmail[], link?: string) => atomFeed("k7q2m9abcdef", feedUrl, emails.map((e) => atomEntry("k7q2m9abcdef", e, link ?? `${feedUrl}/${e.id}`)), 0);

describe("codes and addresses", () => {
  it("makes random codes of 12 letters and digits, without look-alikes", () => {
    const code = newCode();
    expect(code).toMatch(/^[a-z2-9]{12}$/);
    expect(code).not.toMatch(/[lo01]/);
    expect(newCode()).not.toBe(code);
  });

  it("finds the code after the + (subaddressing), or the whole local part (a catch-all)", () => {
    expect(codeOf("news+k7q2m9abcdef@in.example.org")).toBe("k7q2m9abcdef");
    expect(codeOf("<NEWS+K7Q2M9ABCDEF@in.example.org>")).toBe("k7q2m9abcdef");
    expect(codeOf("k7q2m9abcdef@news.example")).toBe("k7q2m9abcdef");
    expect(codeOf("news@in.example.org")).toBeNull();
    expect(codeOf("news+short@in.example.org")).toBeNull();
  });

  it("puts the code in NEWSLETTER_ADDRESS, and none without it", () => {
    expect(addressOf("news@in.example.org", "k7q2m9abcdef")).toBe("news+k7q2m9abcdef@in.example.org");
    expect(addressOf(undefined, "k7q2m9abcdef")).toBeNull();
    expect(addressOf("not an address", "k7q2m9abcdef")).toBeNull();
  });

  it("takes a tag's hash, or null for no tag, and refuses anything else", () => {
    expect(cleanTagHash(TECH)).toBe(TECH);
    expect(cleanTagHash("0f8fad5b-d9cb-469f-a165-70867728950e")).toBeUndefined();
    expect(cleanTagHash(null)).toBeNull();
    expect(cleanTagHash(undefined)).toBeUndefined();
    expect(cleanTagHash("")).toBeUndefined();
    expect(cleanTagHash("Tech news")).toBeUndefined();
    expect(cleanTagHash(TECH.toUpperCase())).toBeUndefined();
    expect(cleanTagHash(3)).toBeUndefined();
  });

  it("derives a feed token per code that doesn't give the code away", async () => {
    const token = await feedToken(MASTER, "k7q2m9abcdef");
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(await feedToken(MASTER, "k7q2m9abcdef")).toBe(token);
    expect(await feedToken(MASTER, "k7q2m9abcdeg")).not.toBe(token);
  });

  it("gives each email a token of its own, which isn't the feed's", async () => {
    const token = await emailToken(MASTER, "k7q2m9abcdef", "0123456789abcdef");
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(await emailToken(MASTER, "k7q2m9abcdef", "0123456789abcdef")).toBe(token);
    expect(await emailToken(MASTER, "k7q2m9abcdef", "0123456789abcdee")).not.toBe(token);
    expect(await emailToken(MASTER, "k7q2m9abcdeg", "0123456789abcdef")).not.toBe(token);
    expect(token).not.toBe(await feedToken(MASTER, "k7q2m9abcdef"));
    expect(emailUrlOf("https://w.example", "k7q2m9abcdef", "0123456789abcdef", token)).toBe(`https://w.example/newsletters/k7q2m9abcdef/e/0123456789abcdef/${token}`);
  });
});

describe("reading an email", () => {
  it("keeps the sender's name, the subject and the HTML, without attachments", async () => {
    const email = await emailOf(new TextEncoder().encode(rawEmail({ attachment: true })), 5);
    expect(email).toMatchObject({ at: 5, from: "The Weekly", site: "https://weekly.example", subject: "Issue 12" });
    expect(email.html).toContain("<b>reader</b>");
    expect(JSON.stringify(email)).not.toContain("JVBERi0");
    expect(email.id).toMatch(/^[0-9a-f]{16}$/);
  });

  it("turns a text-only email into paragraphs, escaped", async () => {
    const email = await emailOf(new TextEncoder().encode(rawEmail({ html: "", text: "One <two>\r\nline\r\n\r\nThree" })), 5);
    expect(email.html).toBe("<p>One &lt;two&gt;<br>line</p>\n<p>Three</p>");
  });

  it("finds the sender's website from their address, without the mail subdomain", () => {
    expect(senderSite("hello@weekly.example")).toBe("https://weekly.example");
    expect(senderSite("News@Email.NYTimes.com")).toBe("https://nytimes.com");
    expect(senderSite("hi@mail.example.co.uk")).toBe("https://example.co.uk");
    expect(senderSite("hi@example.be")).toBe("https://example.be");
    expect(senderSite("hi@localhost")).toBeNull();
    expect(senderSite("no address")).toBeNull();
    expect(senderSite(undefined)).toBeNull();
  });

  it("cuts very long HTML", async () => {
    const email = await emailOf(new TextEncoder().encode(rawEmail({ html: "<p>" + "x".repeat(MAX_HTML_CHARS + 100) + "</p>" })), 5);
    expect(email.html.length).toBe(MAX_HTML_CHARS);
  });
});

describe("an inbox", () => {
  it("is made once, and refuses mail before it is made", async () => {
    const storage = new MemoryStorage();
    const inbox = new NewsletterInbox(storage, MASTER, "k7q2m9abcdef");
    expect(await inbox.receive(new TextEncoder().encode(rawEmail()))).toBe(false);
    expect(await inbox.create("owner")).toBe(true);
    expect(await inbox.create("someone")).toBe(false);
    expect(await inbox.owner()).toBe("owner");
  });

  it("keeps an address under its total size, the oldest going first", async () => {
    const storage = new MemoryStorage();
    const now = 1_000 * DAY;
    const key = (i: number) => `m:${String(now + i).padStart(15, "0")}:${String(i).padStart(16, "0")}`;
    const quarter = { iv: new Uint8Array(12), data: new Uint8Array(MAX_INBOX_TOTAL_BYTES / 4) };
    for (let i = 0; i < 6; i++) storage.map.set(key(i), quarter);
    expect((await pruneInbox(storage, now)).map(([k]) => k)).toEqual([2, 3, 4, 5].map(key));
    expect([...storage.map.keys()].filter((k) => k.startsWith("m:"))).toEqual([2, 3, 4, 5].map(key));
  });

  it("keeps the emails encrypted, newest first, at most KEEP and none older than KEEP_DAYS", async () => {
    let now = 1_000 * DAY;
    const storage = new MemoryStorage();
    const inbox = new NewsletterInbox(storage, MASTER, "k7q2m9abcdef", () => now);
    await inbox.create("owner");
    await inbox.receive(new TextEncoder().encode(rawEmail({ subject: "Old" })));
    now += (KEEP_DAYS + 1) * DAY;
    for (let i = 0; i < KEEP + 2; i++) {
      now += 1000;
      await inbox.receive(new TextEncoder().encode(rawEmail({ subject: `Issue ${i}` })));
    }
    const kept = await inbox.emails(1000);
    expect(kept.length).toBe(KEEP);
    expect(kept[0].subject).toBe(`Issue ${KEEP + 1}`);
    expect(kept.some((e) => e.subject === "Old")).toBe(false);
    expect(await inbox.email(kept[3].id)).toEqual(kept[3]);
    // Stored encrypted: the subject isn't readable in storage.
    expect(JSON.stringify([...storage.map.values()].map((v) => (v as { data?: Uint8Array }).data && [...(v as { data: Uint8Array }).data]))).not.toContain("Issue");
  });

  it("writes an Atom feed titled Newsletters, with each email's page as its link", () => {
    const feed = feedOf("https://w.example/newsletters/k7q2m9abcdef/t", [{ id: "0123456789abcdef", at: 0, from: "The Weekly", subject: "Issue <1>", html: "<p>Hi</p>" }]);
    expect(feed).toContain("<title>Newsletters</title>");
    expect(feed).toContain("<title>Issue &lt;1&gt;</title>");
    expect(feed).toContain('href="https://w.example/newsletters/k7q2m9abcdef/t/0123456789abcdef"');
    // With the emails' own links, those are used: they don't hold the feed's token.
    const linked = feedOf("https://w.example/newsletters/k7q2m9abcdef/t", [{ id: "0123456789abcdef", at: 0, from: "The Weekly", subject: "S", html: "" }], "https://w.example/newsletters/k7q2m9abcdef/e/0123456789abcdef/x");
    expect(linked).toContain('href="https://w.example/newsletters/k7q2m9abcdef/e/0123456789abcdef/x"');
    expect(linked).not.toContain('/t/0123456789abcdef');
    expect(feed).toContain("<content type=\"html\">&lt;p&gt;Hi&lt;/p&gt;</content>");
    expect(feed).toContain("<name>The Weekly</name></author>");
  });

  it("names the sender's website in the feed, when known", () => {
    const feed = feedOf("https://w.example/f", [{ id: "0123456789abcdef", at: 0, from: "The Weekly", site: "https://weekly.example", subject: "S", html: "" }]);
    expect(feed).toContain("<author><name>The Weekly</name><uri>https://weekly.example</uri></author>");
  });
});

describe("the website of an email kept before senders had one", () => {
  it("takes the sender's address when the name was one", () => {
    expect(guessSite({ from: "events@mail.bozar.be", html: "" })).toBe("https://bozar.be");
    expect(guessSite({ from: "Bozar <events@bozar.be>", html: "" })).toBe("https://bozar.be");
  });

  it("else takes the website the email links to most, leaving out mailing services and social networks", () => {
    const html = `
      <a href="https://www.bozar.be/en/calendar">Calendar</a>
      <a href='https://tickets.bozar.be/buy'>Tickets</a>
      <a href="https://partner.example/x">Partner</a>
      <a href="https://bozar.us1.list-manage.com/track/click?u=1">Tracked</a>
      <a href="https://bozar.us1.list-manage.com/track/click?u=2">Tracked</a>
      <a href="https://bozar.us1.list-manage.com/unsubscribe">Unsubscribe</a>
      <a href="https://www.facebook.com/bozar">Facebook</a>
      <a href="https://www.instagram.com/bozar">Instagram</a>
      <a href="https://www.instagram.com/bozar2">Instagram</a>`;
    expect(guessSite({ from: "Bozar", html })).toBe("https://bozar.be");
  });

  it("finds none from a single link, or from links to mailing services only", () => {
    expect(guessSite({ from: "Bozar", html: '<a href="https://bozar.be">Site</a>' })).toBeNull();
    expect(guessSite({ from: "Bozar", html: '<a href="https://x.list-manage.com/a">a</a><a href="https://x.list-manage.com/b">b</a>' })).toBeNull();
    expect(guessSite({ from: "", html: "" })).toBeNull();
  });

  it("is looked for once per email, a few per feed load, and kept", async () => {
    let now = 1_000 * DAY;
    const storage = new MemoryStorage();
    const inbox = new NewsletterInbox(storage, MASTER, "k7q2m9abcdef", () => now);
    await inbox.create("owner");
    const html = '<p><a href="https://www.bozar.be/a">a</a> <a href="https://www.bozar.be/b">b</a></p>';
    const count = BACKFILL_PER_LOAD + 2;
    for (let i = 0; i < count; i++) {
      now += 1000;
      // A sender with a name but no address: as every email was kept before 2026-11-15.
      await inbox.receive(new TextEncoder().encode(rawEmail({ subject: `Issue ${i}`, from: "Bozar", html })));
    }
    const first = await inbox.emails();
    expect(first.filter((e) => e.site === "https://bozar.be").length).toBe(BACKFILL_PER_LOAD);
    expect(first.slice(BACKFILL_PER_LOAD).every((e) => !e.site && !e.siteGuessed)).toBe(true);
    const second = await inbox.emails();
    expect(second.every((e) => e.site === "https://bozar.be" && e.siteGuessed)).toBe(true);
    // Kept: the feed names the website, and an email's page reads the same.
    expect(feedOf("https://w.example/f", second)).toContain("<uri>https://bozar.be</uri>");
    expect(await inbox.email(second[0].id)).toEqual(second[0]);
  });

  it("is not looked for again when none was found", async () => {
    const storage = new MemoryStorage();
    const inbox = new NewsletterInbox(storage, MASTER, "k7q2m9abcdef");
    await inbox.create("owner");
    await inbox.receive(new TextEncoder().encode(rawEmail({ from: "Someone", html: "<p>No links</p>" })));
    const [email] = await inbox.emails();
    expect(email.site).toBeUndefined();
    expect(email.siteGuessed).toBe(true);
    const stored = [...storage.map.entries()].find(([k]) => k.startsWith("m:"))![1];
    await inbox.emails();
    expect([...storage.map.entries()].find(([k]) => k.startsWith("m:"))![1]).toEqual(stored);
  });
});

describe("unsubscribing", () => {
  it("reads List-Unsubscribe: the first https address, the first mailto, one-click only with https", () => {
    expect(unsubscribeOf("<mailto:a@x.example?subject=stop>, <https://x.example/u?id=1>, <https://y.example/u>", "List-Unsubscribe=One-Click")).toEqual({
      https: "https://x.example/u?id=1",
      mailto: "mailto:a@x.example?subject=stop",
      oneClick: true,
    });
    expect(unsubscribeOf("<https://x.example/u\r\n ?id=1>", undefined)).toEqual({ https: "https://x.example/u?id=1", oneClick: false });
    expect(unsubscribeOf("<mailto:a@x.example>", "List-Unsubscribe=One-Click")).toEqual({ mailto: "mailto:a@x.example", oneClick: false });
    expect(unsubscribeOf("<http://x.example/u>, <ftp://x.example>", "List-Unsubscribe=One-Click")).toBeNull();
    expect(unsubscribeOf("https://x.example/u", undefined)).toBeNull();
    expect(unsubscribeOf(undefined, undefined)).toBeNull();
    expect(unsubscribeOf("<https://x.example/u>", "Something=Else")).toEqual({ https: "https://x.example/u", oneClick: false });
  });

  it("keeps the headers with the email", async () => {
    const raw = `From: News <news@x.example>\r\nSubject: Hi\r\nList-Unsubscribe: <https://x.example/u>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\r\nContent-Type: text/html\r\n\r\n<p>Hi</p>\r\n`;
    expect((await emailOf(new TextEncoder().encode(raw), 1)).unsubscribe).toEqual({ https: "https://x.example/u", oneClick: true });
    expect((await emailOf(new TextEncoder().encode(rawEmail()), 1)).unsubscribe).toBeUndefined();
  });

  it("finds an unsubscribe link in the HTML, in six languages, on public https hosts only", () => {
    const link = (html: string) => unsubscribeLinkOf(html, checkTarget);
    expect(link('<a href="https://x.example/read">Read</a> <a href="https://x.example/u?a=1&amp;b=2">Unsubscribe</a>')).toBe("https://x.example/u?a=1&b=2");
    expect(link('<a href="https://x.example/p/stop">Click <b>here</b> to unsubscribe</a>')).toBe("https://x.example/p/stop");
    expect(link("<a href='https://x.example/unsubscribe?u=9'>here</a>")).toBe("https://x.example/unsubscribe?u=9");
    for (const words of ["Uitschrijven", "Afmelden", "Se désabonner", "se d&eacute;sinscrire", "Abbestellen", "Hier abmelden", "Darse de baja", "Cancelar suscripción", "Annulla iscrizione", "Disiscriviti"]) {
      expect(link(`<a href="https://x.example/l/42">${words}</a>`), words).toBe("https://x.example/l/42");
    }
    expect(link('<a href="http://x.example/unsubscribe">Unsubscribe</a>')).toBeNull();
    expect(link('<a href="https://192.168.1.1/unsubscribe">Unsubscribe</a>')).toBeNull();
    expect(link('<a href="https://localhost/unsubscribe">Unsubscribe</a>')).toBeNull();
    expect(link('<a href="javascript:alert(1)">Unsubscribe</a>')).toBeNull();
    expect(link('<a href="https://x.example/read">Read more</a>')).toBeNull();
  });

  it("isn't kept busy by an email with thousands of unfinished links", () => {
    const start = Date.now();
    for (const bit of ["<a>", "<a ", "<", "</a", "</abbr>", "<a href=x>"]) {
      const many = bit.repeat(Math.ceil(400_000 / bit.length));
      expect(unsubscribeLinkOf(many, checkTarget)).toBeNull();
      unsubscribeLinkOf(`${many}</a>`, checkTarget);
      expect(unsubscribeLinkOf(`<a href="https://x.example/u">Unsubscribe</a >${many}`, checkTarget)).toBe("https://x.example/u");
    }
    expect(Date.now() - start).toBeLessThan(5000);
  }, 60_000);

  it("chooses: one-click done, else open, else mailto, else the HTML's link, else none", async () => {
    const sent: string[] = [];
    const ok = async (url: string) => {
      sent.push(url);
      return new Response("", { status: 202 });
    };
    const failing = async () => {
      throw new Error("timeout");
    };
    const html = '<a href="https://x.example/stop">Unsubscribe</a>';
    expect(await unsubscribeAnswer({ html, unsubscribe: { https: "https://x.example/one", oneClick: true } }, ok, checkTarget)).toEqual({ done: true });
    expect(sent).toEqual(["https://x.example/one"]);
    expect(await unsubscribeAnswer({ html, unsubscribe: { https: "https://x.example/one", oneClick: true } }, failing, checkTarget)).toEqual({ open: "https://x.example/one" });
    expect(await unsubscribeAnswer({ html, unsubscribe: { https: "https://x.example/one", oneClick: false } }, ok, checkTarget)).toEqual({ open: "https://x.example/one" });
    expect(sent).toHaveLength(1);
    expect(await unsubscribeAnswer({ html, unsubscribe: { mailto: "mailto:a@x.example", oneClick: false } }, ok, checkTarget)).toEqual({ mailto: "mailto:a@x.example" });
    expect(await unsubscribeAnswer({ html }, ok, checkTarget)).toEqual({ open: "https://x.example/stop" });
    expect(await unsubscribeAnswer({ html: "<p>Hi</p>" }, ok, checkTarget)).toEqual({ none: true });
    // A private or numeric host is neither contacted nor opened.
    expect(await unsubscribeAnswer({ html: "", unsubscribe: { https: "https://127.0.0.1/u", oneClick: true } }, ok, checkTarget)).toEqual({ none: true });
    expect(await unsubscribeAnswer({ html: "", unsubscribe: { https: "https://intranet.internal/u", oneClick: true } }, ok, checkTarget)).toEqual({ none: true });
    expect(sent).toHaveLength(1);
  });
});

describe("newsletter addresses, from sign-in to feed", () => {
  it("makes an address for a tag, takes mail for it and serves it as a feed", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const made = await call(env, "POST", "/account/newsletters", key, { tagHash: TECH });
    expect(made.status).toBe(201);
    const address = (await made.json()) as { code: string; tagHash: string | null; address: string; feedUrl: string };
    expect(address.tagHash).toBe(TECH);
    expect(address.address).toBe(`news+${address.code}@in.example.org`);
    expect(address.feedUrl).toMatch(new RegExp(`^https://worker.example/newsletters/${address.code}/[0-9a-f]{32}$`));

    const list = (await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: { code: string }[] };
    expect(list.addresses.map((a) => a.code)).toEqual([address.code]);

    const email = message(address.address, rawEmail());
    await receiveEmail(email, env);
    expect(email.rejected).toBeNull();

    const feed = await handle(new Request(address.feedUrl), env, async () => new Response("unused", { status: 500 }));
    expect(feed.status).toBe(200);
    expect(feed.headers.get("Content-Type")).toContain("application/atom+xml");
    const xml = await feed.text();
    expect(xml).toContain("<title>Newsletters</title>");
    expect(xml).toContain("<title>Issue 12</title>");

    // The entry's link: the email as a sandboxed page.
    const link = /rel="alternate" type="text\/html" href="([^"]+)"/.exec(xml)![1];
    const page = await handle(new Request(link), env, async () => new Response("unused", { status: 500 }));
    expect(page.status).toBe(200);
    expect(page.headers.get("Content-Security-Policy")).toMatch(/^sandbox allow-popups allow-popups-to-escape-sandbox;/);
    expect(await page.text()).toContain("<b>reader</b>");
    // It opens that email only: it doesn't hold the feed's token, and a changed token opens nothing.
    expect(link).toMatch(new RegExp(`^https://worker.example/newsletters/${address.code}/e/[0-9a-f]{16}/[0-9a-f]{32}$`));
    expect(link).not.toContain(address.feedUrl.split("/").pop()!);
    const forged = link.replace(/[0-9a-f]{32}$/, "0".repeat(32));
    expect((await handle(new Request(forged), env, async () => new Response("", { status: 500 }))).status).toBe(404);
    // A link from before keeps working for articles already kept.
    const old = `${address.feedUrl}/${link.split("/")[6]}`;
    expect((await handle(new Request(old), env, async () => new Response("", { status: 500 }))).status).toBe(200);

    // The web app loads it through the feed loader, which answers its own address itself.
    const proxied = await handle(new Request(`https://worker.example/?url=${encodeURIComponent(address.feedUrl)}`, { headers: { Origin: APP } }), env, async () => new Response("unused", { status: 500 }));
    expect(proxied.status).toBe(200);
    expect(proxied.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(await proxied.text()).toContain("Issue 12");
  });

  it("refuses a wrong feed token, an unknown address and a too large email", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const address = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string; address: string; feedUrl: string };
    const wrong = address.feedUrl.replace(/[0-9a-f]{32}$/, "0".repeat(32));
    expect((await handle(new Request(wrong), env, async () => new Response("", { status: 500 }))).status).toBe(404);

    const unknown = message("news+zzzzzzzzzzzz@in.example.org", rawEmail());
    await receiveEmail(unknown, env);
    expect(unknown.rejected).toBe("Unknown address");
    const noCode = message("news@in.example.org", rawEmail());
    await receiveEmail(noCode, env);
    expect(noCode.rejected).toBe("Unknown address");
    const big = message(address.address, rawEmail());
    Object.defineProperty(big, "rawSize", { value: 5 * 1024 * 1024 });
    await receiveEmail(big, env);
    expect(big.rejected).toBe("Message too large");
  });

  it("needs a sign-in, and a tag id, and NEWSLETTER_ADDRESS on the server", async () => {
    const { env } = accounts();
    expect((await call(env, "POST", "/account/newsletters", null, { tagHash: TECH })).status).toBe(401);
    const key = await signIn(env);
    expect((await call(env, "POST", "/account/newsletters", key, { tagHash: "Tech news" })).status).toBe(400);
    expect((await call(env, "POST", "/account/newsletters", key, {})).status).toBe(400);
    const off = accounts("");
    const offKey = await signIn(off.env);
    expect((await call(off.env, "POST", "/account/newsletters", offKey, { tagHash: TECH })).status).toBe(503);
  });

  it("removing an address stops its mail and deletes its emails; another account can't remove it", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    const other = await signIn(env, 7);
    const address = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string; address: string };
    await receiveEmail(message(address.address, rawEmail()), env);
    expect((await call(env, "DELETE", `/account/newsletters?code=${address.code}`, other)).status).toBe(404);
    expect((await call(env, "DELETE", `/account/newsletters?code=${address.code}`, key)).status).toBe(204);
    expect(objects.get(`newsletter:${address.code}`)!.storage.map.size).toBe(0);
    const later = message(address.address, rawEmail());
    await receiveEmail(later, env);
    expect(later.rejected).toBe("Unknown address");
    expect(((await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: unknown[] }).addresses).toEqual([]);
  });

  it("gives each tag one address, and one without a tag: asking again gives the same", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const first = await call(env, "POST", "/account/newsletters", key, { tagHash: TECH });
    const again = await call(env, "POST", "/account/newsletters", key, { tagHash: TECH });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    const a = (await first.json()) as { code: string };
    expect(((await again.json()) as { code: string }).code).toBe(a.code);
    const general = await call(env, "POST", "/account/newsletters", key, { tagHash: null });
    expect(general.status).toBe(201);
    const g = (await general.json()) as { code: string; tagHash: string | null };
    expect(g.tagHash).toBeNull();
    expect(g.code).not.toBe(a.code);
    expect((await call(env, "POST", "/account/newsletters", key, { tagHash: null })).status).toBe(200);
    const list = (await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: { code: string; tagHash: string | null }[] };
    expect(list.addresses.map((x) => [x.tagHash, x.code])).toEqual([
      [TECH, a.code],
      [null, g.code],
    ]);
  });

  it("two devices asking at once still get one address for the tag", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const [x, y] = await Promise.all([call(env, "POST", "/account/newsletters", key, { tagHash: TECH }), call(env, "POST", "/account/newsletters", key, { tagHash: TECH })]);
    const codes = [((await x.json()) as { code: string }).code, ((await y.json()) as { code: string }).code];
    expect(codes[0]).toBe(codes[1]);
    const list = (await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: unknown[] };
    expect(list.addresses.length).toBe(1);
  });

  it("forgets addresses made by name before one per tag", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    const made = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string; address: string };
    await receiveEmail(message(made.address, rawEmail()), env);
    // Made the old way: a tag's name instead of its id.
    for (const object of objects.values()) {
      const list = (await object.storage.get<{ code: string; tagHash?: string | null; tag?: string; createdAt: number }[]>("newsletters")) ?? null;
      if (list) await object.storage.put("newsletters", list.map(({ code, createdAt }) => ({ code, tag: "Tech", createdAt })));
    }
    expect(((await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: unknown[] }).addresses).toEqual([]);
    expect((await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).status).toBe(201);
    expect(objects.get(`newsletter:${made.code}`)!.storage.map.size).toBe(0);
  });

  it("unsubscribes with one click through the feed's address, and says what to open otherwise", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const address = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string; address: string; feedUrl: string };
    let issue = 0;
    const withHeaders = (list: string, post = "", html = "<p>Hi</p>") =>
      `From: "The Weekly" <hello@weekly.example>\r\nTo: ${address.address}\r\nSubject: Issue ${++issue}\r\nList-Unsubscribe: ${list}\r\n${post ? `List-Unsubscribe-Post: ${post}\r\n` : ""}MIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${html}\r\n`;
    const idOfNewest = async () => {
      const xml = await (await handle(new Request(address.feedUrl), env, async () => new Response("", { status: 500 }))).text();
      // Emails arriving in the same millisecond: the one of this subject.
      return new RegExp(`<id>urn:content:newsletter:[a-z0-9]{12}:([0-9a-f]{16})</id>\\s*<title>Issue ${issue}</title>`).exec(xml)![1];
    };
    const calls: { url: string; init?: RequestInit }[] = [];
    let status = 200;
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response("", { status });
    };
    const unsubscribe = (id: string, headers: Record<string, string> = {}, url = `${address.feedUrl}/unsubscribe`) =>
      handle(new Request(url, { method: "POST", headers, body: JSON.stringify({ id }) }), env, fetcher);

    await receiveEmail(message(address.address, withHeaders("<mailto:leave@weekly.example>, <https://weekly.example/u/1>", "List-Unsubscribe=One-Click")), env);
    const id = await idOfNewest();
    const done = await unsubscribe(id);
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ done: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://weekly.example/u/1");
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.body).toBe("List-Unsubscribe=One-Click");
    expect(calls[0].init?.redirect).toBe("manual");
    expect((calls[0].init?.headers as Record<string, string>)["Content-Type"]).toBe("application/x-www-form-urlencoded");

    // The sender refuses (or redirects): the address is opened instead.
    status = 302;
    expect(await (await unsubscribe(id)).json()).toEqual({ open: "https://weekly.example/u/1" });
    status = 500;
    expect(await (await unsubscribe(id)).json()).toEqual({ open: "https://weekly.example/u/1" });

    // Without one-click: opened, nothing sent; only a mailto: written; neither: the HTML's link.
    calls.length = 0;
    await receiveEmail(message(address.address, withHeaders("<https://weekly.example/u/2>")), env);
    expect(await (await unsubscribe(await idOfNewest())).json()).toEqual({ open: "https://weekly.example/u/2" });
    await receiveEmail(message(address.address, withHeaders("<mailto:leave@weekly.example?subject=unsubscribe>")), env);
    expect(await (await unsubscribe(await idOfNewest())).json()).toEqual({ mailto: "mailto:leave@weekly.example?subject=unsubscribe" });
    await receiveEmail(message(address.address, rawEmail({ subject: `Issue ${++issue}`, html: '<p>Bye? <a href="https://weekly.example/afmelden?u=3">Uitschrijven</a></p>' })), env);
    expect(await (await unsubscribe(await idOfNewest())).json()).toEqual({ open: "https://weekly.example/afmelden?u=3" });
    await receiveEmail(message(address.address, rawEmail({ subject: `Issue ${++issue}` })), env);
    expect(await (await unsubscribe(await idOfNewest())).json()).toEqual({ none: true });
    expect(calls).toEqual([]);

    // A private host is never contacted, nor opened.
    await receiveEmail(message(address.address, withHeaders("<https://10.0.0.1/u>", "List-Unsubscribe=One-Click")), env);
    expect(await (await unsubscribe(await idOfNewest())).json()).toEqual({ none: true });
    expect(calls).toEqual([]);

    // The web app calls it directly: CORS for its own address only.
    const preflight = await handle(new Request(`${address.feedUrl}/unsubscribe`, { method: "OPTIONS", headers: { Origin: APP } }), env, fetcher);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(preflight.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    const fromApp = await unsubscribe(id, { Origin: APP, "Content-Type": "application/json" });
    expect(fromApp.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect((await unsubscribe(id, { Origin: "https://evil.example" })).status).toBe(403);

    // A wrong token, an unknown email, a bad id or a GET: nothing.
    expect((await unsubscribe(id, {}, `${address.feedUrl.replace(/[0-9a-f]{32}$/, "0".repeat(32))}/unsubscribe`)).status).toBe(404);
    expect((await unsubscribe("0".repeat(16))).status).toBe(404);
    expect((await unsubscribe("nope")).status).toBe(400);
    expect((await handle(new Request(`${address.feedUrl}/unsubscribe`), env, fetcher)).status).toBe(405);
  });

  it("gives a tag a new address: the old one keeps delivering into the same feed for 14 days, then is refused", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    let now = Date.UTC(2026, 10, 15);
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      type Shown = { code: string; address: string; feedUrl: string; oldUntil?: number };
      const first = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as Shown;
      await receiveEmail(message(first.address, rawEmail({ subject: "Before" })), env);
      expect(first.oldUntil).toBeUndefined();

      const renewed = await call(env, "POST", "/account/newsletters/new", key, { code: first.code });
      expect(renewed.status).toBe(200);
      const second = (await renewed.json()) as Shown;
      // Same tag, same feed; only the address mail goes to is new.
      expect(second.code).toBe(first.code);
      expect(second.feedUrl).toBe(first.feedUrl);
      expect(second.address).not.toBe(first.address);
      expect(second.address).toMatch(/^news\+[a-z0-9]{12}@in\.example\.org$/);
      expect(second.oldUntil).toBe(now + OLD_ADDRESS_DAYS * DAY);
      const listed = (await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: Shown[] };
      expect(listed.addresses).toEqual([expect.objectContaining({ code: first.code, address: second.address, oldUntil: second.oldUntil })]);
      // The old address's codes never leave the feed loader.
      expect(Object.keys(listed.addresses[0]).sort()).toEqual(["address", "code", "createdAt", "feedUrl", "oldUntil", "tagHash"]);

      // Both addresses deliver into the same feed, with what was there before.
      now += 13 * DAY;
      const toOld = message(first.address, rawEmail({ subject: "To the old one" }));
      await receiveEmail(toOld, env);
      expect(toOld.rejected).toBeNull();
      const toNew = message(second.address, rawEmail({ subject: "To the new one" }));
      await receiveEmail(toNew, env);
      expect(toNew.rejected).toBeNull();
      const xml = await (await handle(new Request(first.feedUrl), env, async () => new Response("", { status: 500 }))).text();
      expect(xml).toContain("Before");
      expect(xml).toContain("To the old one");
      expect(xml).toContain("To the new one");

      // After 14 days the old one is refused; the new one still works, and the feed keeps everything.
      now += 2 * DAY;
      const late = message(first.address, rawEmail({ subject: "Too late" }));
      await receiveEmail(late, env);
      expect(late.rejected).toBe("Unknown address");
      const still = message(second.address, rawEmail({ subject: "Still here" }));
      await receiveEmail(still, env);
      expect(still.rejected).toBeNull();
      const after = await (await handle(new Request(first.feedUrl), env, async () => new Response("", { status: 500 }))).text();
      expect(after).toContain("Before");
      expect(after).toContain("Still here");
      expect(after).not.toContain("Too late");
      expect(((await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: Shown[] }).addresses[0].oldUntil).toBeUndefined();

      // Another new one: the second address keeps working for 14 days, and later stops too.
      const third = (await (await call(env, "POST", "/account/newsletters/new", key, { code: first.code })).json()) as Shown;
      expect(third.address).not.toBe(second.address);
      const toSecond = message(second.address, rawEmail({ subject: "To the second" }));
      await receiveEmail(toSecond, env);
      expect(toSecond.rejected).toBeNull();
      now += 15 * DAY;
      const secondLate = message(second.address, rawEmail());
      await receiveEmail(secondLate, env);
      expect(secondLate.rejected).toBe("Unknown address");
      // A code that stopped and sends mail on is forgotten.
      expect(objects.get(`newsletter:${codeOf(second.address)}`)!.storage.map.size).toBe(0);
      const toThird = message(third.address, rawEmail({ subject: "To the third" }));
      await receiveEmail(toThird, env);
      expect(toThird.rejected).toBeNull();
      expect(await (await handle(new Request(first.feedUrl), env, async () => new Response("", { status: 500 }))).text()).toContain("To the third");

      // Removing the address removes every code it had.
      expect((await call(env, "DELETE", `/account/newsletters?code=${first.code}`, key)).status).toBe(204);
      for (const address of [first, third]) expect(objects.get(`newsletter:${codeOf(address.address)}`)!.storage.map.size).toBe(0);
      const gone = message(third.address, rawEmail());
      await receiveEmail(gone, env);
      expect(gone.rejected).toBe("Unknown address");
    } finally {
      clock.mockRestore();
    }
  });

  it("a new address needs a sign-in, an address of this account, and isn't given endlessly", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const other = await signIn(env, 7);
    const address = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string };
    expect((await call(env, "POST", "/account/newsletters/new", null, { code: address.code })).status).toBe(401);
    expect((await call(env, "POST", "/account/newsletters/new", other, { code: address.code })).status).toBe(404);
    expect((await call(env, "POST", "/account/newsletters/new", key, {})).status).toBe(404);
    expect((await call(env, "GET", "/account/newsletters/new", key)).status).toBe(405);
    for (let i = 0; i < MAX_OLD_ADDRESSES; i++) expect((await call(env, "POST", "/account/newsletters/new", key, { code: address.code })).status).toBe(200);
    expect((await call(env, "POST", "/account/newsletters/new", key, { code: address.code })).status).toBe(429);
  });

  it("deleting the account deletes its addresses", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    const address = (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string; address: string };
    await receiveEmail(message(address.address, rawEmail()), env);
    const renewed = (await (await call(env, "POST", "/account/newsletters/new", key, { code: address.code })).json()) as { address: string };
    expect((await call(env, "DELETE", "/account", key)).status).toBe(204);
    expect(objects.get(`newsletter:${address.code}`)!.storage.map.size).toBe(0);
    expect(objects.get(`newsletter:${codeOf(renewed.address)}`)!.storage.map.size).toBe(0);
  });
});

describe("addresses that are removed (#489)", () => {
  const make = async (env: Env, key: string) => (await (await call(env, "POST", "/account/newsletters", key, { tagHash: TECH })).json()) as { code: string; address: string };
  const list = async (env: Env, key: string) => ((await (await call(env, "GET", "/account/newsletters", key)).json()) as { addresses: { code: string }[] }).addresses;
  /** The inbox [code] doesn't answer until the returned function is called. */
  const broken = (objects: ReturnType<typeof accounts>["objects"], code: string) => {
    const inbox = objects.get(`newsletter:${code}`)!.account;
    const { fetch } = inbox;
    inbox.fetch = async () => {
      throw new Error("not now");
    };
    return () => (inbox.fetch = fetch);
  };

  it("deletes the account first, and an inbox that couldn't be emptied later", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    const { code } = await make(env, key);
    const repair = broken(objects, code);
    expect((await call(env, "DELETE", "/account", key)).status).toBe(204);
    const { account, storage } = objects.get(key.slice(0, 32))!;
    expect((await call(env, "GET", "/account/sync", key)).status).toBe(401);
    expect((await account.fetch(new Request("https://account/holds", { method: "POST", headers: { "X-Account": key.slice(0, 32) } }))).status).toBe(404);
    repair();
    await account.alarm();
    expect(objects.get(`newsletter:${code}`)!.storage.map.size).toBe(0);
    expect(storage.map.size).toBe(0);
  });

  it("tries the inboxes of a deleted account again, also when it is cut off right after the account is gone", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    const { code } = await make(env, key);
    const { account, storage } = objects.get(key.slice(0, 32))!;
    let alarm: number | null = null;
    const deleteAll = storage.deleteAll.bind(storage);
    const get = storage.get.bind(storage);
    Object.assign(storage, {
      setAlarm: async (at: number) => void (alarm = at),
      deleteAll: async () => {
        await deleteAll();
        Object.assign(storage, { get: () => Promise.reject(new Error("cut off")) });
      },
    });
    await call(env, "DELETE", "/account", key).catch(() => undefined);
    expect(alarm).not.toBeNull();
    Object.assign(storage, { get });
    await account.alarm();
    expect(objects.get(`newsletter:${code}`)!.storage.map.size).toBe(0);
    expect(storage.map.size).toBe(0);
  });

  it("an address that is renewed while it is removed leaves no inbox behind", async () => {
    for (let wait = 0; wait < 30; wait++) {
      const { env, objects } = accounts();
      const key = await signIn(env);
      const { code } = await make(env, key);
      const renewing = call(env, "POST", "/account/newsletters/new", key, { code });
      for (let i = 0; i < wait; i++) await Promise.resolve();
      await call(env, "DELETE", `/account/newsletters?code=${code}`, key);
      await renewing;
      expect(await list(env, key)).toEqual([]);
      for (const [name, { storage }] of objects) if (name.startsWith("newsletter:")) expect([wait, storage.map.size]).toEqual([wait, 0]);
    }
  });

  it("an address made while its tag's other one is removed is in the list or gone", async () => {
    for (let wait = 0; wait < 30; wait++) {
      const { env, objects } = accounts();
      const key = await signIn(env);
      const { code } = await make(env, key);
      const making = make(env, key);
      for (let i = 0; i < wait; i++) await Promise.resolve();
      await call(env, "DELETE", `/account/newsletters?code=${code}`, key);
      await making;
      const kept = new Set((await list(env, key)).map((a) => a.code));
      for (const [name, { storage }] of objects) if (name.startsWith("newsletter:") && !kept.has(name.slice(11))) expect([wait, storage.map.size]).toEqual([wait, 0]);
    }
  });
});

describe("a feed that always arrives (2026-12-21)", () => {
  const read = async (env: Env, url: string) => (await handle(new Request(url), env, async () => new Response("unused", { status: 500 }))).text();
  const titles = (xml: string) => [...xml.matchAll(/<title>(Issue[^<]*)<\/title>/g)].map((m) => m[1]);
  const nextOf = (xml: string) => /<link rel="next" href="([^"]+)"\/>/.exec(xml)?.[1] ?? null;
  const setup = async () => {
    const { env, objects } = accounts();
    const address = (await (await call(env, "POST", "/account/newsletters", await signIn(env), { tagHash: TECH })).json()) as { code: string; address: string; feedUrl: string };
    return { env, address, storage: objects.get(`newsletter:${address.code}`)!.storage };
  };

  it("leaves out characters XML can't hold", () => {
    const feed = feedOf("https://w.example/f", [{ id: "0123456789abcdef", at: 0, from: "A\u0000B", subject: "Hi\u0008 \ud83d", html: "<p>a\u001fb\uffff \ud83d\ude00\t\n</p>" }]);
    expect(feed).toContain("<name>AB</name>");
    expect(feed).toContain("<title>Hi </title>");
    expect(feed).toContain("&lt;p&gt;ab \ud83d\ude00\t\n&lt;/p&gt;");
  });

  it("gives every email kept, page after page", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 1), toFake: ["Date"] });
    try {
      const { env, address } = await setup();
      for (let i = 0; i < KEEP; i++) {
        vi.setSystemTime(Date.now() + 1000);
        await receiveEmail(message(address.address, rawEmail({ subject: `Issue ${i}` })), env);
      }
      const seen: string[] = [];
      for (let url: string | null = address.feedUrl; url; ) {
        const xml = await read(env, url);
        seen.push(...titles(xml));
        url = nextOf(xml);
        if (url) expect(url.startsWith(`${address.feedUrl}?before=`)).toBe(true);
      }
      expect(seen).toEqual(Array.from({ length: KEEP }, (_, i) => `Issue ${KEEP - 1 - i}`));
      expect((await handle(new Request(`${address.feedUrl}?before=x`), env, async () => new Response("", { status: 500 }))).status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a page under the apps' limit, with at least one email", async () => {
    const { env, address } = await setup();
    // Quotes are six times as long once escaped.
    const html = `<p>${'"'.repeat(MAX_HTML_CHARS)}</p>`;
    for (let i = 0; i < 4; i++) await receiveEmail(message(address.address, rawEmail({ subject: `Issue ${i}`, html })), env);
    let pages = 0;
    const seen = new Set<string>();
    for (let url: string | null = address.feedUrl; url; pages++) {
      const xml = await read(env, url);
      expect(new TextEncoder().encode(xml).byteLength).toBeLessThan(MAX_FEED_BYTES + 2000);
      titles(xml).forEach((t) => seen.add(t));
      url = nextOf(xml);
    }
    expect(pages).toBe(2);
    expect(seen.size).toBe(4);
  });

  it("shows no email past its 90 days and deletes it, also when nothing arrives any more", async () => {
    const start = Date.UTC(2026, 11, 1);
    vi.useFakeTimers({ now: start, toFake: ["Date"] });
    try {
      const { env, address, storage } = await setup();
      let alarm: number | null = null;
      Object.assign(storage, { getAlarm: async () => alarm, setAlarm: async (at: number) => void (alarm = at) });
      await receiveEmail(message(address.address, rawEmail()), env);
      expect(alarm).toBeGreaterThan(start + KEEP_DAYS * DAY);
      const link = /type="text\/html" href="([^"]+)"/.exec(await read(env, address.feedUrl))![1];
      vi.setSystemTime(start + KEEP_DAYS * DAY + 2000);
      expect((await handle(new Request(link), env, async () => new Response("", { status: 500 }))).status).toBe(404);
      await new Account({ storage, getWebSockets: () => [] } as unknown as DurableObjectState, env).alarm();
      expect([...storage.map.keys()].filter((k) => k.startsWith("m:"))).toEqual([]);
      expect(titles(await read(env, address.feedUrl))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers 400 to a body that isn't an object, and reads HTML with impossible entities", async () => {
    const { env, address } = await setup();
    const key = await signIn(env);
    expect((await call(env, "POST", "/account/newsletters", key, null)).status).toBe(400);
    expect((await call(env, "POST", "/account/newsletters/new", key, null)).status).toBe(404);
    expect((await handle(new Request(`${address.feedUrl}/unsubscribe`, { method: "POST", body: "null" }), env, async () => new Response("", { status: 500 }))).status).toBe(400);
    expect(unsubscribeLinkOf('<a href="https://x.example/u">Unsubscribe &#99999999; &#xfffffff;</a>', checkTarget)).toBe("https://x.example/u");
  });
});

describe("a newsletter in plain text", () => {
  it("has its addresses as links", () => {
    expect(textAsHtml("Confirm: https://a.example/c?x=1&y=2.\nBye <b>\n\n(See https://a.example/more)")).toBe(
      '<p>Confirm: <a href="https://a.example/c?x=1&amp;y=2">https://a.example/c?x=1&amp;y=2</a>.<br>Bye &lt;b&gt;</p>\n<p>(See <a href="https://a.example/more">https://a.example/more</a>)</p>',
    );
    expect(textAsHtml("https://en.wikipedia.org/wiki/Mercury_(planet) and http://... or javascript:x")).toBe(
      '<p><a href="https://en.wikipedia.org/wiki/Mercury_(planet)">https://en.wikipedia.org/wiki/Mercury_(planet)</a> and http://... or javascript:x</p>',
    );
  });

  it("leaves out the marks around a link, not the ones in it", () => {
    const linked = (text: string) => [...textAsHtml(text).matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(linked("*https://a.example/b*, _https://a.example/c_ and 'https://a.example/d'.")).toEqual(["https://a.example/b", "https://a.example/c", "https://a.example/d"]);
    expect(linked("Your code: https://a.example/?t=ab_ and https://a.example/x*")).toEqual(["https://a.example/?t=ab_", "https://a.example/x*"]);
    expect(linked("[https://a.example/e](https://a.example/f) [https://a.example/g]")).toEqual(["https://a.example/e", "https://a.example/f", "https://a.example/g"]);
  });

  it("is quick for a long run of brackets", () => {
    const start = performance.now();
    textAsHtml("https://a" + ")".repeat(500_000) + " https://b(" + ")".repeat(500_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

it("a sender's name of only control characters is no name, also of an email kept before", async () => {
  const email = await emailOf(new TextEncoder().encode(rawEmail({ from: "=?utf-8?Q?=01?= <x@evil.example>" })), 5);
  expect(email.from).toBe("x@evil.example");
  expect(feedOf("https://w.example/f", [{ ...email, from: "\u0001", subject: "\ufffe" }])).toContain("<author><name>Newsletter</name>");
});
