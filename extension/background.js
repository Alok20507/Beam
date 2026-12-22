import { api, signIn, signInOtherGoogleAccount, setExtensionBadge, checkForUpdate, wakeServer } from "./api.js";

const ICON = "icons/icon128.png";
let looping = false;
let menuSig = "";
let creatingOffscreen = null;
let isIdle = false;
let popupOpenCount = 0;

// Smart free-tier adaptive polling:
// - 0 to 5 min after Beam use/send/receive: 12s (snappy real-time replies)
// - 5 to 20 min after Beam use/send/receive: 60s (low-cost warm standby)
// - >20 min or PC idle/locked: sleep (0 server calls so Neon scales to zero)
const ACTIVE_WINDOW_MS = 5 * 60 * 1000;
const STANDBY_WINDOW_MS = 20 * 60 * 1000;
const ACTIVE_POLL_MS = 12_000;
const STANDBY_POLL_MS = 60_000;
const ERROR_BACKOFF_MS = 60_000;
const IDLE_THRESHOLD_SEC = 5 * 60;
const linkByNotif = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function touchBeamActivity() {
  await chrome.storage.local.set({ lastBeamUse: Date.now() });
}

async function getPollDelay() {
  const { lastBeamUse = 0 } = await chrome.storage.local.get("lastBeamUse");
  const age = Date.now() - lastBeamUse;
  if (!lastBeamUse || age > STANDBY_WINDOW_MS) return null; // Deep sleep — let Neon stay at zero
  return age <= ACTIVE_WINDOW_MS ? ACTIVE_POLL_MS : STANDBY_POLL_MS;
}

async function checkIdleState() {
  if (!chrome.idle?.queryState) return false;
  return new Promise((resolve) => {
    chrome.idle.queryState(IDLE_THRESHOLD_SEC, (state) => {
      isIdle = state === "idle" || state === "locked";
      resolve(isIdle);
    });
  });
}

function rememberLink(id, url) {
  linkByNotif.set(id, url);
  if (linkByNotif.size > 50) {
    const first = linkByNotif.keys().next().value;
    if (first !== undefined) linkByNotif.delete(first);
  }
}

async function ensureOffscreen() {
  if (!chrome.offscreen) return false;
  const contexts = await chrome.runtime.getContexts?.({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts && contexts.length > 0) return true;
  if (creatingOffscreen) {
    await creatingOffscreen;
    return true;
  }
  creatingOffscreen = chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["AUDIO_PLAYBACK"],
    justification: "Play subtle notification tones when Beam messages are sent or received.",
  });
  try {
    await creatingOffscreen;
    return true;
  } catch {
    return false;
  } finally {
    creatingOffscreen = null;
  }
}

async function playTone(kind = "receive") {
  const ok = await ensureOffscreen();
  if (!ok) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await chrome.runtime.sendMessage({ type: "play-tone", kind });
      if (res && res.ok) return;
    } catch {}
    await sleep(140);
  }
}

async function notifyUpdateIfNeeded() {
  const { lastUpdateCheck = 0, notifiedVersion = "" } = await chrome.storage.local.get([
    "lastUpdateCheck",
    "notifiedVersion",
  ]);
  if (Date.now() - lastUpdateCheck < 60 * 60 * 1000) return;
  const info = await checkForUpdate();
  if (info && info.version !== notifiedVersion) {
    await chrome.storage.local.set({ notifiedVersion: info.version });
    linkByNotif.set("update:" + info.version, info.downloadUrl || info.pageUrl);
    notify(
      "update:" + info.version,
      `Beam v${info.version} is available`,
      "Click to download the latest version.",
    );
  }
}

function notify(id, title, message, extra = {}) {
  chrome.notifications.create(id, {
    type: "basic",
    iconUrl: ICON,
    title,
    message,
    priority: 2,
    silent: false,
    ...extra,
  });
}

const who = (u) => (u && (u.name || (u.username ? "@" + u.username : ""))) || "A friend";

/* ---------- context menu: "Send with Beam" ---------- */
async function refreshMenus(force) {
  const { token, cachedFriends = [] } = await chrome.storage.local.get(["token", "cachedFriends"]);
  let friends = Array.isArray(cachedFriends) ? cachedFriends : [];
  // Only hit the network for menus when forced or cache is empty (keeps idle usage at zero)
  if (token && (force || !friends.length)) {
    try {
      friends = (await api("/friends")).friends;
      await chrome.storage.local.set({ cachedFriends: friends });
    } catch {}
  }
  const s = JSON.stringify(friends.map((f) => f.id + f.username)) + !!token;
  if (!force && s === menuSig) return;
  menuSig = s;
  await chrome.contextMenus.removeAll();
  const contexts = ["selection", "link", "image", "page"];
  chrome.contextMenus.create({ id: "beam-root", title: "Send with Beam", contexts });
  if (!token) {
    chrome.contextMenus.create({ id: "beam-none", parentId: "beam-root", title: "Sign in from the Beam icon first", contexts, enabled: false });
  } else if (!friends.length) {
    chrome.contextMenus.create({ id: "beam-none", parentId: "beam-root", title: "Add a friend in Beam first", contexts, enabled: false });
  } else {
    for (const f of friends.slice(0, 15)) {
      chrome.contextMenus.create({ id: "friend:" + f.id, parentId: "beam-root", title: "@" + f.username, contexts });
    }
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = String(info.menuItemId);
  if (!id.startsWith("friend:")) return;
  const toUserId = id.slice(7);

  // User explicitly sent from Beam -> wake backend & enter active window immediately
  touchBeamActivity();
  wakeServer();

  let label = "link";
  let payload;
  if (info.mediaType === "image" && info.srcUrl) {
    try {
      const blob = await (await fetch(info.srcUrl)).blob();
      const ext = (blob.type.split("/")[1] || "png").split("+")[0];
      const form = new FormData();
      form.set("toUserId", toUserId);
      form.set("file", blob, "image." + ext);
      payload = { form };
      label = "image";
    } catch {
      payload = { body: { toUserId, text: info.srcUrl } };
    }
  } else if (info.linkUrl) {
    payload = { body: { toUserId, text: info.linkUrl } };
  } else if (info.selectionText) {
    payload = { body: { toUserId, text: info.selectionText } };
    label = "text";
  } else {
    payload = { body: { toUserId, text: info.pageUrl || (tab && tab.url) || "" } };
  }

  try {
    const res = await api("/shares", { method: "POST", retry: true, ...payload });
    if (res && res.share) {
      const { cachedSent = [] } = await chrome.storage.local.get("cachedSent");
      const next = [res.share, ...cachedSent.filter((s) => s.id !== res.share.id)].slice(0, 50);
      await chrome.storage.local.set({ cachedSent: next });
    }
    playTone("send");
    notify("sent:" + Date.now(), "Sent with Beam", "Your " + label + " is on its way.", { priority: 0 });
    loop();
  } catch (e) {
    notify("fail:" + Date.now(), "Couldn't send", e.message, { priority: 0 });
  }
});

/* ---------- event loop (smart on-demand free-tier polling) ---------- */
async function loop() {
  if (looping) return;
  looping = true;
  let tick = 0;
  try {
    while (true) {
      // If the popup is open, it already runs live sync directly — avoid duplicate requests
      if (popupOpenCount > 0) break;
      if (await checkIdleState()) break;
      const delay = await getPollDelay();
      if (delay === null) break; // Deep sleep: user hasn't used Beam in >20m

      const st = await chrome.storage.local.get(["token", "cursor", "reqCount", "prevUnread"]);
      if (!st.token) break;
      const started = Date.now();
      const seen = (await chrome.storage.session.get("seen")).seen || [];
      const qs = new URLSearchParams({
        since: String(st.cursor ?? -1),
        reqCount: String(st.reqCount ?? -1),
        seenCalls: seen.join(","),
        wait: "0",
      });
      let data;
      try {
        data = await api("/sync?" + qs);
      } catch (e) {
        if (e.status === 401) break;
        await sleep(ERROR_BACKOFF_MS);
        continue;
      }

      await chrome.storage.local.set({ cursor: data.cursor });

      // incoming files / links / text
      let shouldChime = false;
      const list = data.shares;
      if (list.length) {
        await touchBeamActivity(); // Stay snappy during active conversations
        const { cachedInbox = [] } = await chrome.storage.local.get("cachedInbox");
        const seenIds = new Set(list.map((s) => s.id));
        const nextInbox = [...list.slice().reverse(), ...cachedInbox.filter((s) => !seenIds.has(s.id))].slice(0, 50);
        await chrome.storage.local.set({ cachedInbox: nextInbox });
      }
      if (list.length > 3) {
        shouldChime = true;
        notify("share:multi", "Beam", `${list.length} new items from your friends`);
      } else {
        for (const s of list) {
          shouldChime = true;
          const kindWord = s.kind === "file" ? "a file" : s.kind === "link" ? "a link" : "a message";
          const body = s.kind === "file" ? s.fileName : (s.text || "").slice(0, 120);
          if (s.kind === "link") rememberLink("share:" + s.id, s.text);
          notify("share:" + s.id, `${who(s.from)} sent you ${kindWord}`, body || "Open Beam to view it");
        }
      }

      // incoming screen shares
      for (const c of data.calls) {
        shouldChime = true;
        await touchBeamActivity();
        seen.push(c.id);
        notify("call:" + c.id, `${who(c.from)} wants to share their screen`, "Click to watch", {
          requireInteraction: true,
          buttons: [{ title: "Watch" }, { title: "Decline" }],
        });
      }
      if (data.calls.length) await chrome.storage.session.set({ seen: seen.slice(-30) });

      // friend requests
      const prev = st.reqCount ?? -1;
      if (prev >= 0 && data.requests.length > prev) {
        shouldChime = true;
        const n = data.requests[data.requests.length - 1];
        notify("req:" + n.friendshipId, "New friend request", `${who(n)} wants to connect on Beam`);
      }

      // Also chime whenever unread count rises (covers account-switch & missed-cursor edge cases)
      const prevUnread = st.prevUnread ?? -1;
      if (prevUnread >= 0 && data.unread > prevUnread) {
        shouldChime = true;
      }

      await chrome.storage.local.set({ reqCount: data.requests.length, prevUnread: data.unread });

      if (shouldChime) playTone("receive");

      setExtensionBadge(data.unread + data.requests.length);

      tick++;
      const nextDelay = await getPollDelay();
      if (nextDelay === null) break;
      const elapsed = Date.now() - started;
      if (elapsed < nextDelay) await sleep(nextDelay - elapsed);
    }
  } finally {
    looping = false;
  }
}

function openWatch(callId) {
  touchBeamActivity();
  chrome.tabs.create({ url: chrome.runtime.getURL("view.html?call=" + callId) });
}

chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  touchBeamActivity();
  if (id.startsWith("call:")) return openWatch(id.slice(5));
  if (linkByNotif.has(id)) return chrome.tabs.create({ url: linkByNotif.get(id) });
  chrome.action.openPopup?.().catch(() => {});
});

chrome.notifications.onButtonClicked.addListener(async (id, idx) => {
  chrome.notifications.clear(id);
  touchBeamActivity();
  if (!id.startsWith("call:")) return;
  const callId = id.slice(5);
  if (idx === 0) openWatch(callId);
  else {
    try {
      await api(`/calls/${callId}`, { method: "POST", body: { action: "decline" } });
    } catch {}
  }
});

// Gentle local check every 1m (costs zero server calls when sleeping >20m)
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "wake" && !isIdle && popupOpenCount === 0) {
    getPollDelay().then((delay) => {
      if (delay !== null) loop();
    });
  }
});

if (chrome.idle?.onStateChanged) {
  chrome.idle.setDetectionInterval?.(IDLE_THRESHOLD_SEC);
  chrome.idle.onStateChanged.addListener((state) => {
    isIdle = state === "idle" || state === "locked";
    if (state === "active" && popupOpenCount === 0) {
      getPollDelay().then((delay) => {
        if (delay !== null) loop();
      });
    }
  });
}

// Track open popup cleanly so background doesn't double-poll, and start active window on close
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "popup") return;
  popupOpenCount++;
  touchBeamActivity();
  wakeServer();
  port.onDisconnect.addListener(() => {
    popupOpenCount = Math.max(0, popupOpenCount - 1);
    touchBeamActivity();
    if (popupOpenCount === 0) loop();
  });
});

function boot() {
  chrome.alarms.create("wake", { periodInMinutes: 1 });
  refreshMenus(false);
}

chrome.runtime.onInstalled.addListener(() => {
  boot();
  touchBeamActivity();
  notifyUpdateIfNeeded();
});
chrome.runtime.onStartup.addListener(boot);
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "login") {
    (async () => {
      try {
        touchBeamActivity();
        wakeServer();
        const user = msg.otherAccount
          ? await signInOtherGoogleAccount()
          : await signIn(msg.manualEmail, { switchAccount: Boolean(msg.switchAccount) });
        if (!user.username) {
          notify("login:ok", "Signed in to Beam", "Click the Beam icon to pick your username.");
        }
        sendResponse({ ok: true, user });
      } catch (e) {
        sendResponse({ ok: false, error: e && e.message ? e.message : String(e), code: e && e.code });
      }
    })();
    return true;
  }
  if (msg && msg.type === "wake") {
    touchBeamActivity();
    if (msg.forcePing) wakeServer(true);
    if (msg.refreshMenus) refreshMenus(true);
    if (msg.checkUpdates) notifyUpdateIfNeeded();
    if (popupOpenCount === 0) loop();
  }
  if (msg && msg.type === "play-send-tone") {
    playTone("send");
  }
  if (msg && msg.type === "test-notification") {
    playTone("receive");
    notify("test:" + Date.now(), "Beam notifications work", "You'll hear this chime when friends message you.");
  }
  if (msg && msg.type === "menus") refreshMenus(true);
});
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && ch.token) {
    refreshMenus(true);
    if (ch.token.newValue) {
      touchBeamActivity();
      if (popupOpenCount === 0) loop();
    }
  }
});

// On SW restart, only resume polling if the user was recently active in Beam
getPollDelay().then((delay) => {
  if (delay !== null && popupOpenCount === 0) loop();
});
