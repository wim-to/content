// Runs only on the Content web app's own pages (manifest.json). It tells the page the extension is
// there and passes its fetch requests to background.js, which loads them with this browser's own
// cookies. Messages carry {source: "content-web" | "content-extension"} so nothing else is answered.

// The version in manifest.json, so it is written in one place only.
const VERSION = chrome.runtime.getManifest().version;

function hello() {
  window.postMessage({ source: "content-extension", type: "hello", version: VERSION }, window.location.origin);
}

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const message = event.data;
  if (!message || message.source !== "content-web") return;
  if (message.type === "ping") {
    hello();
    return;
  }
  if (message.type !== "fetch" || typeof message.id !== "string" || typeof message.url !== "string") return;
  const reply = (answer) => {
    const result = answer ?? { ok: false, problem: "offline" };
    window.postMessage({ source: "content-extension", type: "fetched", id: message.id, ...result }, window.location.origin);
  };
  try {
    chrome.runtime.sendMessage({ type: "fetch", url: message.url }, reply);
  } catch {
    // The extension was updated or removed while this page was open: the page goes on without it.
    delete document.documentElement.dataset.contentExtension;
    reply();
  }
});

document.documentElement.dataset.contentExtension = VERSION;
hello();
