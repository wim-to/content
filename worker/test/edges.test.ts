import { expect, it } from "vitest";
import { handle } from "../src/index";
import { emailOf, MAX_ADDRESSES, MAX_OLD_ADDRESSES, NewsletterInbox, unsubscribeOf } from "../src/newsletters";
import { APP, MASTER, Mem, world } from "./world";

const libraryOf = (text: string) => ({ baseVersion: 0, data: { format: "rss-reader-sync", version: 2, secret: text } });

/** [w] with calls to newsletter inboxes that take a moment, as on Cloudflare, so requests cross. */
function slowInboxes(w: ReturnType<typeof world>) {
  const real = w.env.ACCOUNTS!;
  w.env.ACCOUNTS = {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      fetch: async (input: string, init?: RequestInit) => {
        if (id.startsWith("newsletter:")) await new Promise((r) => setTimeout(r, 5));
        return (real.get(id as never) as unknown as { fetch: typeof fetch }).fetch(input, init);
      },
    }),
  } as unknown as DurableObjectNamespace;
}

it("an address added to a deleted account doesn't open the account its owner made again", async () => {
  const w = world();
  const ann = await w.open("/account/email/start", "ann@x.example");
  await w.open("/account/email/add", "bob@x.example", ann.key);
  expect((await w.call("DELETE", "/account", ann.key)).status).toBe(204);
  const again = await w.open("/account/email/start", "ann@x.example");
  await w.call("PUT", "/account/sync", again.key, libraryOf("ann's new library"));

  const bob = await w.open("/account/email/start", "bob@x.example");
  expect(await (await w.call("GET", "/account/sync", bob.key)).text()).not.toContain("ann's new library");
  // Added again, it opens the new account.
  await w.call("DELETE", "/account", bob.key);
  await w.open("/account/email/add", "bob@x.example", again.key);
  const added = await w.open("/account/email/start", "bob@x.example");
  expect(await (await w.call("GET", "/account/sync", added.key)).text()).toContain("ann's new library");
});

it("someone who added their own address keeps it after deleting the account and signing in again", async () => {
  const w = world();
  const ann = await w.open("/account/email/start", "ann@x.example");
  await w.open("/account/email/add", "ann@x.example", ann.key);
  await w.call("DELETE", "/account", ann.key);
  await w.open("/account/email/start", "ann@x.example");
  const bob = await w.open("/account/email/start", "bob@x.example");
  await expect(w.open("/account/email/add", "ann@x.example", bob.key)).rejects.toThrow("This addre");
});

it("an address added before accounts were told apart still opens its account", async () => {
  const w = world();
  const ann = await w.open("/account/email/start", "ann@x.example");
  await w.call("PUT", "/account/sync", ann.key, libraryOf("ann's library"));
  await w.open("/account/email/add", "bob@x.example", ann.key);
  for (const [name, o] of w.objects) if (name.startsWith("email:")) o.storage.map.delete("born");
  const bob = await w.open("/account/email/start", "bob@x.example");
  expect(await (await w.call("GET", "/account/sync", bob.key)).text()).toContain("ann's library");
});

it("requests at once keep to the most addresses, and to the most new ones for one", async () => {
  const w = world();
  slowInboxes(w);
  const ann = await w.open("/account/email/start", "ann@x.example");
  await Promise.all(Array.from({ length: MAX_ADDRESSES + 20 }, (_, i) => w.call("POST", "/account/newsletters", ann.key, { tagHash: i.toString(16).padStart(64, "0") })));
  const { addresses } = (await (await w.call("GET", "/account/newsletters", ann.key)).json()) as { addresses: { code: string }[] };
  expect(addresses.length).toBe(MAX_ADDRESSES);
  const renewed = await Promise.all(Array.from({ length: 20 }, () => w.call("POST", "/account/newsletters/new", ann.key, { code: addresses[0].code })));
  expect(renewed.filter((r) => r.status === 200).length).toBe(MAX_OLD_ADDRESSES);
});

it("a new address isn't given while the old one can't be told to stop", async () => {
  const w = world();
  const ann = await w.open("/account/email/start", "ann@x.example");
  const made = (await (await w.call("POST", "/account/newsletters", ann.key, { tagHash: null })).json()) as { code: string; address: string };
  const real = w.env.ACCOUNTS!;
  w.env.ACCOUNTS = {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      fetch: async (input: string, init?: RequestInit) => (input.endsWith("/nlRetire") ? new Response("", { status: 500 }) : (real.get(id as never) as unknown as { fetch: typeof fetch }).fetch(input, init)),
    }),
  } as unknown as DurableObjectNamespace;
  expect((await w.call("POST", "/account/newsletters/new", ann.key, { code: made.code })).status).toBe(503);
  w.env.ACCOUNTS = real;
  const { addresses } = (await (await w.call("GET", "/account/newsletters", ann.key)).json()) as { addresses: { address: string }[] };
  expect(addresses.map((a) => a.address)).toEqual([made.address]);
});

it("an address that wasn't renewed after all goes on taking mail", async () => {
  const w = world();
  const ann = await w.open("/account/email/start", "ann@x.example");
  const made = (await (await w.call("POST", "/account/newsletters", ann.key, { tagHash: null })).json()) as { code: string };
  const real = w.env.ACCOUNTS!;
  let lost = 0;
  w.env.ACCOUNTS = {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      fetch: async (input: string, init?: RequestInit) => {
        const answer = await (real.get(id as never) as unknown as { fetch: typeof fetch }).fetch(input, init);
        if (input.endsWith("/nlRetire") && lost++ === 0) throw new Error("the answer got lost");
        return answer;
      },
    }),
  } as unknown as DurableObjectNamespace;
  expect((await w.call("POST", "/account/newsletters/new", ann.key, { code: made.code })).status).toBe(503);
  expect(lost).toBe(2);
  expect(w.objects.get(`newsletter:${made.code}`)!.storage.map.has("until")).toBe(false);
});

it("an object that fails still gives an answer the web app may read", async () => {
  const w = world();
  const ann = await w.open("/account/email/start", "ann@x.example");
  w.env.ACCOUNTS = {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: async () => {
        throw new Error("Durable Object is overloaded");
      },
    }),
  } as unknown as DurableObjectNamespace;
  const answer = await w.call("GET", "/account/sync", ann.key);
  expect([answer.status, answer.headers.get("Access-Control-Allow-Origin")]).toEqual([500, APP]);
  expect((await w.call("GET", "/account/sync", ann.key, undefined, { Origin: "https://other.example" })).headers.get("Access-Control-Allow-Origin")).toBeNull();
});

it("a body far over the limit isn't read whole before it is refused", async () => {
  const w = world();
  let read = 0;
  const chunk = new Uint8Array(1024 * 1024).fill(97);
  const body = new ReadableStream({
    pull(c) {
      if (read >= 90) return c.close();
      read++;
      c.enqueue(chunk);
    },
  });
  const answer = await handle(new Request("https://worker.example/account/email/start", { method: "POST", body, duplex: "half" } as RequestInit), w.env, async () => new Response());
  expect(answer.status).toBe(413);
  expect(read).toBeLessThan(5);
});

it("an email that arrives while its address is deleted leaves nothing", async () => {
  const storage = new Mem();
  const inbox = new NewsletterInbox(storage, MASTER, "abcdefghjkmn");
  await inbox.create("x");
  const kept = inbox.receive(new TextEncoder().encode("From: a@b.example\r\n\r\nsecret"));
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await inbox.deleteAll();
  expect(await kept).toBe(false);
  expect([...storage.map.keys()]).toEqual([]);
});

it("a kept email always fits a stored value (2 MB)", async () => {
  const email = await emailOf(new TextEncoder().encode("From: a@b.example\r\nContent-Type: text/html\r\n\r\n" + "\u0001".repeat(600_000) + "end"), 1);
  expect(new TextEncoder().encode(JSON.stringify(email)).byteLength).toBeLessThan(2 * 1024 * 1024);
});

it("a List-Unsubscribe of only '<' is read quickly", () => {
  const start = performance.now();
  expect(unsubscribeOf("<".repeat(100_000), null)).toBeNull();
  expect(performance.now() - start).toBeLessThan(500);
});
