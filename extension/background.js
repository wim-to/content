// Content's browser extension (#168), the part that fetches. It only answers the Content web app
// (bridge.js runs on its address only) and only fetches what the web app asks for: one https page or
// feed at a time, with this browser's own cookies, so sites that block the feed loader, and paywalls
// you pay for, load as they do in your browser. It never fetches anything on its own, keeps nothing
// and doesn't look at your browsing. It also holds the right-click menu: Save to Content on a page or
// a link (#257).

const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 30000;

/**
 * True for an address the extension may fetch: an https page on the public web, by name. The same
 * rules as the feed loader (worker/src/index.ts, checkTarget): an article's link comes from its
 * feed, and a feed must not be able to point this browser, with its cookies, at a router, a
 * company intranet or a program on this computer.
 */
function allowed(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== "443") return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  // Addresses by number (IPv4 or IPv6) and names without a dot are refused: pages have names.
  if (/^[\d.]+$/.test(host) || host.startsWith("[") || !host.includes(".")) return false;
  return true;
}

/** What was sent, or null once it is more than `most` bytes: the rest of a huge file isn't fetched. */
async function upTo(most, response) {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    parts.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

async function load(url) {
  if (!allowed(url)) return { ok: false, problem: "notAllowed" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: "include", redirect: "follow", signal: controller.signal });
    // A redirect that left the public web was followed (a script can't see where one goes), but what came back is not passed on.
    if (response.url && !allowed(response.url)) return { ok: false, problem: "notAllowed" };
    if (!response.ok) return { ok: false, problem: response.status === 404 || response.status === 410 ? "notFound" : "server" };
    const bytes = await upTo(MAX_BYTES, response);
    if (!bytes) return { ok: false, problem: "tooLarge" };
    // Bytes as base64, so the web app decodes the text with the page's own charset.
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { ok: true, url: response.url || url, contentType: response.headers.get("Content-Type") || "", body: btoa(binary) };
  } catch {
    return { ok: false, problem: "offline" };
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Only the bridge on the web app's own pages may ask (the manifest runs it nowhere else).
  if (!sender.tab || message?.type !== "fetch" || typeof message.url !== "string") return false;
  load(message.url).then(reply);
  return true;
});

// Right-click menu (#257): Save to Content on the page, Save link to Content on a link. Like the
// toolbar button, it opens the web app with the address, which saves it and shows Save and share.
const WEB_APP = "https://content.wim.to";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "save-page", title: chrome.i18n.getMessage("saveToContent"), contexts: ["page"], documentUrlPatterns: ["https://*/*", "http://*/*"] });
    chrome.contextMenus.create({ id: "save-link", title: chrome.i18n.getMessage("saveLinkToContent"), contexts: ["link"], targetUrlPatterns: ["https://*/*", "http://*/*"] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // A link's text only in Firefox; without one the web app reads the page's own title.
  const [url, title] = info.menuItemId === "save-link" ? [info.linkUrl, info.linkText ?? ""] : [info.pageUrl ?? tab?.url, tab?.title ?? ""];
  if (!url || !/^https?:\/\//.test(url)) return;
  chrome.tabs.create({ url: `${WEB_APP}/?save=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}`, index: tab ? tab.index + 1 : undefined });
});
