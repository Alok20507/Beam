import { api, signOut, uploadFileDirect, setExtensionBadge, formatBadge, checkForUpdate, wakeServer, API_BASE, GOOGLE, WEB_CLIENT_ID } from "./api.js";
import { h, icon, avatar, toast, playSendSound, fmtTime, fmtDayLabel, fmtDateTime, fmtChatTime, fmtSize, copyText, copyImageBlob, saveBlob, sig, host, shortLink } from "./ui.js";

const $ = (s) => document.querySelector(s);
const S = {
  user: null,
  friendsLoaded: false,
  friends: [],
  incoming: [],
  outgoing: [],
  inbox: [],
  sent: [],
  calls: [],
  update: null,
  tab: "send",
  to: null,
  chatOpen: false,
  files: [],
  box: "inbox",
  code: null,
  sigs: {},
  waking: false,
  lastNewId: null,
  syncCursor: -1,
  syncTick: 0,
};
const thumbs = new Map();
const blobCache = new Map();
let popupPort = null;

function show(id) {
  for (const s of document.querySelectorAll(".screen")) s.classList.toggle("hidden", s.id !== id);
}
const err = (e) => toast(e && e.message ? e.message : String(e), "bad");

/* ================= boot ================= */
async function boot() {
  for (const el of document.querySelectorAll("[data-i]")) el.replaceWith(icon(el.dataset.i, 22));
  $("#a-clip").append(icon("clip", 14), "Clipboard");
  $("#a-tab").append(icon("tab", 14), "This tab");
  $("#a-file").append(icon("attach", 14), "File");
  $("#a-screen").append(icon("screen", 20));
  $("#chat-back").append(icon("back", 22));
  $("#chat-add-friend").append(icon("plus", 18));
  $("#send").append(icon("arrowUp", 18));
  $("#signout").append(icon("logout", 16), "Sign out");

  setupLogin();
  // Immediately tell the background worker Beam was clicked & start waking serverless + Neon in parallel
  try {
    popupPort = chrome.runtime.connect({ name: "popup" });
  } catch {}
  const cached = await chrome.storage.local.get([
    "token",
    "user",
    "cachedFriends",
    "cachedIncoming",
    "cachedOutgoing",
    "cachedInbox",
    "cachedSent",
    "activeFriend",
    "updateAvailable",
    "lastUpdateCheck",
    "cursor",
  ]);
  if (!cached.token) return show("v-login");

  // Wake backend right now while we paint the cached UI on frame 1
  wakeServer();
  if (typeof cached.cursor === "number") S.syncCursor = cached.cursor;

  // Render immediately from cache so opening the popup feels instant (zero black void)
  if (Array.isArray(cached.cachedFriends)) {
    S.friends = cached.cachedFriends;
    S.friendsLoaded = true;
  }
  if (Array.isArray(cached.cachedIncoming)) S.incoming = cached.cachedIncoming;
  if (Array.isArray(cached.cachedOutgoing)) S.outgoing = cached.cachedOutgoing;
  if (Array.isArray(cached.cachedInbox)) S.inbox = cached.cachedInbox;
  if (Array.isArray(cached.cachedSent)) S.sent = cached.cachedSent;
  if (cached.updateAvailable) S.update = cached.updateAvailable;
  if (cached.activeFriend) S.to = cached.activeFriend;
  if (S.friends.length && (!S.to || !S.friends.find((x) => x.id === S.to))) S.to = S.friends[0].id;
  if (cached.user) {
    S.user = cached.user;
    enter();
  }
  // Check for newer release quietly in background (at most once every 6 hours)
  if (!cached.lastUpdateCheck || Date.now() - cached.lastUpdateCheck > 6 * 60 * 60 * 1000) {
    checkForUpdate().then((info) => {
      S.update = info;
      renderUpdateBanner();
    });
  }

  // Revalidate with the server in the background
  try {
    const { user } = await api("/me");
    const needScreenSwitch = !S.user || Boolean(S.user.username) !== Boolean(user.username);
    S.user = user;
    await chrome.storage.local.set({ user });
    if (needScreenSwitch) enter();
  } catch (e) {
    if (e.status === 401) {
      await chrome.storage.local.remove(["token", "user"]);
      show("v-login");
    } else if (!S.user) {
      if (e.status === 0) $("#login-err").textContent = e.message;
      show("v-login");
    } else {
      err(e);
    }
  }
}

function suggestUsername(user) {
  const base = ((user && user.email ? user.email.split("@")[0] : "") || (user && user.name) || "user")
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, "")
    .slice(0, 18);
  return base.length >= 3 ? base : "beam_" + (base || "user");
}

function enter() {
  if (!S.user.username) {
    show("v-username");
    const inp = $("#username-input");
    $("#username-err").textContent = "";
    if (!inp.value) inp.value = suggestUsername(S.user);
    return;
  }
  show("v-main");
  setupMain();
  refresh();
}

/* ================= login ================= */
function setupLogin() {
  const btn = $("#btn-login");
  let loginLabel = GOOGLE ? "Continue with Google" : "Continue with your Chrome account";
  btn.textContent = loginLabel;
  $("#login-note").textContent = "Uses the Google account signed in to this Chrome profile.";
  chrome.storage.local.get("lastUser").then(({ lastUser }) => {
    if (lastUser && (lastUser.username || lastUser.name)) {
      const label = lastUser.username ? "@" + lastUser.username : lastUser.name;
      loginLabel = `Continue as ${label}`;
      if (!btn.disabled) btn.textContent = loginLabel;
      $("#login-note").textContent = lastUser.email
        ? `Signed in to this Chrome profile as ${lastUser.email}.`
        : "Uses the Google account signed in to this Chrome profile.";
    }
  });
  const otherBtn = $("#btn-other-account");
  if (otherBtn) {
    otherBtn.classList.toggle("hidden", !WEB_CLIENT_ID);
    otherBtn.onclick = () => doLogin(true);
  }
  async function doLogin(otherAccount = false) {
    btn.disabled = true;
    if (otherBtn) otherBtn.disabled = true;
    btn.textContent = "Signing in…";
    $("#login-err").textContent = "";
    try {
      // Delegate to background service worker so closing the popup during
      // Google's account chooser does NOT abort the login request.
      const res = await chrome.runtime.sendMessage({
        type: "login",
        manualEmail: $("#manual-email").value,
        otherAccount,
      });
      if (!res || !res.ok) {
        const e = new Error((res && res.error) || "Sign-in failed");
        e.code = res && res.code;
        throw e;
      }
      S.user = res.user;
      enter();
    } catch (e) {
      if (e.code === "NEED_EMAIL") $("#manual-email").classList.remove("hidden");
      $("#login-err").textContent = e.message;
    } finally {
      btn.disabled = false;
      if (otherBtn) otherBtn.disabled = false;
      btn.textContent = loginLabel;
    }
  }
  btn.onclick = () => doLogin(false);

  // username (matches Profile tab's clean input behavior with zero value mutation while typing)
  const inp = $("#username-input");
  inp.addEventListener("input", () => {
    const cleaned = inp.value.trim().replace(/^@/, "").toLowerCase();
    const ok = /^[a-z0-9_.]{3,20}$/.test(cleaned);
    $("#username-hint").textContent = ok ? "Looks good — press Save" : "3–20 letters, numbers, . or _";
  });
  const save = async () => {
    $("#username-err").textContent = "";
    const cleaned = inp.value.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_.]{3,20}$/.test(cleaned)) {
      $("#username-err").textContent = "Use 3–20 letters, numbers, dots or underscores";
      return;
    }
    const saveBtn = $("#btn-username");
    saveBtn.disabled = true;
    try {
      const { user } = await api("/me", { method: "PATCH", body: { username: cleaned } });
      S.user = user;
      await chrome.storage.local.set({
        user,
        lastUser: { name: user.name, username: user.username, email: user.email },
      });
      chrome.runtime.sendMessage({ type: "wake" }).catch(() => {});
      enter();
    } catch (e) {
      $("#username-err").textContent = e.message;
    } finally {
      saveBtn.disabled = false;
    }
  };
  $("#btn-username").onclick = save;
  inp.onkeydown = (e) => e.key === "Enter" && save();
}

/* ================= main shell ================= */
let mainReady = false;
function setupMain() {
  if (mainReady) return;
  mainReady = true;

  for (const b of document.querySelectorAll(".tabbar button")) b.onclick = () => setTab(b.dataset.tab);
  $("#brand-link").onclick = () => chrome.tabs.create({ url: API_BASE });
  $("#top-avatar").onclick = () => setTab("me");
  $("#go-friends").onclick = () => setTab("friends");
  $("#chat-add-friend").onclick = () => setTab("friends");
  $("#chat-back").onclick = () => closeChat();
  $("#btn-retry-load")?.addEventListener("click", () => {
    $("#send-spin")?.classList.remove("hidden");
    $("#send-retry")?.classList.add("hidden");
    refresh();
  });

  setupSend();
  setupInbox();
  setupFriends();
  setupMe();

  // Listen for instant updates from background.js (right-click sends & incoming messages)
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local") return;
    let touched = false;
    if (ch.cachedFriends && Array.isArray(ch.cachedFriends.newValue)) {
      S.friends = ch.cachedFriends.newValue;
      S.friendsLoaded = true;
      touched = true;
    }
    if (ch.cachedInbox && Array.isArray(ch.cachedInbox.newValue)) {
      const pending = S.inbox.filter((x) => x.pending);
      S.inbox = [...ch.cachedInbox.newValue, ...pending];
      touched = true;
    }
    if (ch.cachedSent && Array.isArray(ch.cachedSent.newValue)) {
      const pending = S.sent.filter((x) => x.pending);
      const serverIds = new Set(ch.cachedSent.newValue.map((x) => x.id));
      S.sent = [...ch.cachedSent.newValue, ...pending.filter((p) => !serverIds.has(p.id))];
      touched = true;
    }
    if (touched) {
      renderAll();
      if (S.tab === "send" && S.chatOpen && S.to) markRead(S.to);
    }
  });

  // Render cached avatar & active Chats/Shared/Friends state immediately on frame 1
  if (S.user) $("#top-avatar").replaceChildren(avatar(S.user, 32));
  renderUpdateBanner();
  renderAll();
  setInterval(() => {
    if (!document.hidden) smartTick();
  }, 3500);
  setInterval(tickCode, 1000);
}

function setWaking(on) {
  if (S.waking === on) return;
  S.waking = on;
  const st = $("#chat-status");
  if (!st || !S.chatOpen) return;
  if (on) {
    st.textContent = "Waking up…";
    st.classList.add("waking");
  } else {
    st.classList.remove("waking");
    const f = S.friends.find((x) => x.id === S.to);
    if (f) updateChatStatus(f);
  }
}

function updateChatStatus(f) {
  const sameLabel = f.name && f.username && f.name.trim().toLowerCase() === f.username.trim().toLowerCase();
  const st = $("#chat-status");
  if (!st) return;
  st.classList.remove("waking");
  st.textContent = f.online
    ? sameLabel ? "Online" : `Online · @${f.username}`
    : sameLabel ? "Offline" : `@${f.username}`;
}

let smartBusy = false;
async function smartTick() {
  if (smartBusy) return;
  smartBusy = true;
  try {
    // If initial friends list hasn't loaded yet, always retry full refresh right away
    if (!S.friendsLoaded) {
      await refresh();
      return;
    }
    S.syncTick++;
    // Full refresh every ~18s (5 ticks); lighter single /sync check in between to save free-tier calls
    if (S.syncTick % 5 === 0) {
      await refresh();
      return;
    }
    const qs = new URLSearchParams({
      since: String(S.syncCursor ?? -1),
      reqCount: String(S.incoming.length),
      wait: "0",
    });
    const sync = await api("/sync?" + qs);
    let touched = false;
    if (Array.isArray(sync.shares) && sync.shares.length) {
      const seenIds = new Set(sync.shares.map((s) => s.id));
      S.inbox = [...sync.shares.slice().reverse(), ...S.inbox.filter((s) => !seenIds.has(s.id))].slice(0, 50);
      chrome.storage.local.set({ cachedInbox: S.inbox, cursor: sync.cursor }).catch(() => {});
      touched = true;
      S.lastNewId = sync.shares[sync.shares.length - 1].id;
    }
    if (typeof sync.cursor === "number") S.syncCursor = sync.cursor;
    if (JSON.stringify(sync.calls) !== JSON.stringify(S.calls)) {
      S.calls = sync.calls;
      touched = true;
    }
    if (Array.isArray(sync.requests) && sync.requests.length !== S.incoming.length) {
      await refresh();
      return;
    }
    if (touched) {
      renderAll();
      if (S.tab === "send" && S.chatOpen && S.to) markRead(S.to);
    }
  } catch (e) {
    if (e.status === 401) location.reload();
  } finally {
    smartBusy = false;
  }
}

function setTab(t) {
  S.tab = t;
  if (t !== "send") S.chatOpen = false;
  $("#v-main").classList.toggle("in-chat", t === "send" && S.chatOpen);
  for (const b of document.querySelectorAll(".tabbar button")) b.classList.toggle("on", b.dataset.tab === t);
  $("#top-avatar").classList.toggle("hidden", t === "me");
  for (const id of ["send", "inbox", "friends", "me"]) $("#tab-" + id).classList.toggle("hidden", id !== t);
  if (t === "inbox") {
    S.sigs.inbox = null;
    renderInbox();
  }
  if (t === "friends") loadCode();
  if (t === "send") {
    renderSendState();
    if (!S.friendsLoaded) refresh();
  }
}

async function refresh() {
  const wakeTimer = setTimeout(() => setWaking(true), 1200);
  try {
    const [fRes, inboxRes, sentRes, syncRes] = await Promise.allSettled([
      api("/friends", { retry: true }),
      api("/shares?box=inbox", { retry: true }),
      api("/shares?box=sent", { retry: true }),
      api("/sync?since=-1", { retry: true }),
    ]);

    const allFailed = [fRes, inboxRes, sentRes, syncRes].every((r) => r.status === "rejected");
    const unauthorized = [fRes, inboxRes, sentRes, syncRes].some(
      (r) => r.status === "rejected" && r.reason && r.reason.status === 401,
    );
    if (unauthorized) {
      location.reload();
      return;
    }

    const storagePatch = {};
    if (fRes.status === "fulfilled") {
      S.friends = fRes.value.friends;
      S.friendsLoaded = true;
      S.incoming = fRes.value.incoming;
      S.outgoing = fRes.value.outgoing;
      storagePatch.cachedFriends = S.friends;
      storagePatch.cachedIncoming = S.incoming;
      storagePatch.cachedOutgoing = S.outgoing;
      $("#send-spin")?.classList.remove("hidden");
      $("#send-retry")?.classList.add("hidden");
    }
    if (inboxRes.status === "fulfilled") {
      S.inbox = inboxRes.value.shares;
      storagePatch.cachedInbox = S.inbox;
    }
    if (sentRes.status === "fulfilled") {
      // Preserve any in-flight optimistic bubbles so they never flicker while sending
      const inFlight = S.sent.filter((x) => x.pending);
      const serverIds = new Set(sentRes.value.shares.map((x) => x.id));
      S.sent = [...sentRes.value.shares, ...inFlight.filter((p) => !serverIds.has(p.id))];
      storagePatch.cachedSent = sentRes.value.shares;
    }
    if (syncRes.status === "fulfilled") {
      S.calls = syncRes.value.calls;
      if (typeof syncRes.value.cursor === "number") {
        S.syncCursor = syncRes.value.cursor;
        storagePatch.cursor = S.syncCursor;
      }
    }

    if (S.to && S.friendsLoaded && !S.friends.find((x) => x.id === S.to)) {
      S.to = S.friends[0] ? S.friends[0].id : null;
      S.chatOpen = false;
    } else if (!S.to && S.friends[0]) {
      S.to = S.friends[0].id;
    }

    if (Object.keys(storagePatch).length) {
      chrome.storage.local.set(storagePatch).catch(() => {});
    }

    if (allFailed && !S.friendsLoaded) {
      $("#send-spin")?.classList.add("hidden");
      $("#send-retry")?.classList.remove("hidden");
    }

    renderAll();
    if (S.tab === "send" && S.chatOpen && S.to) markRead(S.to);
  } catch (e) {
    if (e.status === 401) location.reload();
    else if (!S.friendsLoaded) {
      $("#send-spin")?.classList.add("hidden");
      $("#send-retry")?.classList.remove("hidden");
    }
  } finally {
    clearTimeout(wakeTimer);
    setWaking(false);
  }
}

function changed(key, value) {
  const s = sig(value);
  if (S.sigs[key] === s) return false;
  S.sigs[key] = s;
  return true;
}

function renderUpdateBanner() {
  const slot = $("#update-slot");
  if (!slot) return;
  slot.replaceChildren();
  if (!S.update || !S.update.version) return;
  slot.append(
    h(
      "div",
      { class: "update-banner" },
      h("div", { class: "grow" }, h("b", {}, `Beam v${S.update.version} available`), "Download & reload extension to update"),
      h("button", {
        class: "btn sm",
        onclick: () => chrome.tabs.create({ url: S.update.downloadUrl || S.update.pageUrl || API_BASE }),
      }, "Update"),
    ),
  );
}

function renderSendState() {
  const inChat = S.tab === "send" && S.chatOpen && Boolean(S.to) && S.friends.some((f) => f.id === S.to);
  $("#v-main").classList.toggle("in-chat", inChat);
  $("#send-loading").classList.toggle("hidden", S.friendsLoaded);
  $("#send-empty").classList.toggle("hidden", !S.friendsLoaded || S.friends.length > 0);
  $("#chat-list-view").classList.toggle("hidden", !S.friendsLoaded || S.friends.length === 0 || inChat);
  $("#chat-view").classList.toggle("hidden", !inChat);
}

function renderAll() {
  try {
    if (changed("chatList", [S.friends, S.inbox, S.sent])) renderChatList();
  } catch (e) { console.error("chatList render failed:", e); }
  try {
    if (S.chatOpen && S.to && changed("chatThread", [S.to, S.friends, S.inbox, S.sent])) renderChatThread(false);
  } catch (e) { console.error("chatThread render failed:", e); }
  try {
    if (changed("inbox", [S.box, S.inbox, S.sent])) renderInbox();
  } catch (e) { console.error("inbox render failed:", e); }
  try {
    if (changed("friendsTab", [S.friends, S.incoming, S.outgoing])) renderFriends();
  } catch (e) { console.error("friendsTab render failed:", e); }
  try {
    if (changed("banner", S.calls)) renderBanner();
  } catch (e) { console.error("banner render failed:", e); }
  const unread = S.inbox.filter((s) => !s.read).length;
  badge("#b-inbox", unread);
  badge("#b-friends", S.incoming.length);
  setExtensionBadge(unread + S.incoming.length);
  if (S.user && changed("topAvatar", S.user)) $("#top-avatar").replaceChildren(avatar(S.user, 32));
  renderSendState();
}

function badge(sel, n) {
  const el = $(sel);
  el.textContent = formatBadge(n);
  el.classList.toggle("hidden", !n);
}

function renderBanner() {
  const slot = $("#banner-slot");
  slot.replaceChildren();
  for (const c of S.calls) {
    slot.append(
      h(
        "div",
        { class: "banner" },
        icon("screen", 20),
        h("div", { class: "grow" }, `${c.from.name || "@" + c.from.username} is sharing their screen`),
        h("button", { class: "btn sm", onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL("view.html?call=" + c.id) }) }, "Watch"),
      ),
    );
  }
}

/* ================= CHATS (Apple Messages / WhatsApp style) ================= */
function messagesForFriend(friendId) {
  const inc = S.inbox.filter((s) => s.from && s.from.id === friendId).map((s) => ({ ...s, mine: false }));
  const out = S.sent.filter((s) => s.to && s.to.id === friendId).map((s) => ({ ...s, mine: true }));
  return [...inc, ...out].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

function previewText(s) {
  if (!s) return "Tap to start chatting";
  const prefix = s.mine ? "You: " : "";
  if (s.kind === "file") return prefix + (s.mimeType?.startsWith("image/") ? "Photo · " : "File · ") + (s.fileName || "file");
  if (s.kind === "link") return prefix + host(s.text);
  return prefix + (s.text || "").replace(/\s+/g, " ").trim();
}

function renderChatList() {
  const listEl = $("#chat-list");
  if (!listEl) return;
  listEl.replaceChildren();

  const rows = S.friends.map((f) => {
    const msgs = messagesForFriend(f.id);
    const last = msgs[msgs.length - 1] || null;
    const unread = S.inbox.filter((s) => s.from && s.from.id === f.id && !s.read).length;
    return { f, last, unread, ts: last ? new Date(last.createdAt).getTime() : 0 };
  });
  rows.sort((a, b) => b.ts - a.ts || (a.f.username || "").localeCompare(b.f.username || ""));

  for (const { f, last, unread } of rows) {
    listEl.append(
      h(
        "button",
        { class: "chat-row", onclick: () => openChat(f.id) },
        avatar(f, 44, true),
        h(
          "div",
          { class: "grow" },
          h(
            "div",
            { class: "top-line" },
            h("span", { class: "name" }, f.name || "@" + f.username),
            last ? h("span", { class: "chat-time" }, fmtChatTime(last.createdAt)) : null,
          ),
          h(
            "div",
            { class: "bot-line" },
            h("span", { class: "preview" }, previewText(last)),
            unread ? h("span", { class: "unread-pill" }, formatBadge(unread)) : null,
          ),
        ),
      ),
    );
  }
}

function openChat(friendId) {
  S.to = friendId;
  S.chatOpen = true;
  chrome.storage.local.set({ activeFriend: friendId }).catch(() => {});
  S.sigs.chatThread = null;
  if (S.tab !== "send") setTab("send");
  else renderSendState();
  renderChatThread(true);
  markRead(friendId);
  setTimeout(() => $("#msg")?.focus(), 40);
}

function closeChat() {
  S.chatOpen = false;
  S.sigs.chatList = null;
  renderChatList();
  renderSendState();
}

function renderChatThread(forceScroll) {
  const f = S.friends.find((x) => x.id === S.to);
  if (!f) return closeChat();

  const sameLabel = f.name && f.username && f.name.trim().toLowerCase() === f.username.trim().toLowerCase();
  $("#chat-avatar").replaceChildren(avatar(f, 34, true));
  $("#chat-name").textContent = sameLabel ? "@" + f.username : f.name || "@" + f.username;
  if (!S.waking) updateChatStatus(f);

  const thread = $("#chat-thread");
  const nearBottom = forceScroll || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 90;
  thread.replaceChildren();

  const msgs = messagesForFriend(f.id);
  if (!msgs.length) {
    thread.append(
      h(
        "div",
        { class: "empty", style: "margin:auto" },
        h("h2", {}, "Say hi to @" + f.username),
        h("p", {}, "Send a message, link, clipboard, or drop a file."),
      ),
    );
    return;
  }

  let lastDay = "";
  let prevMine = null;
  for (const s of msgs) {
    const day = fmtDayLabel(s.createdAt);
    if (day !== lastDay) {
      lastDay = day;
      prevMine = null;
      thread.append(h("div", { class: "day-sep" }, day));
    }
    const grouped = prevMine === s.mine;
    prevMine = s.mine;
    thread.append(chatBubble(s, grouped));
  }
  S.lastNewId = null;

  if (nearBottom) {
    requestAnimationFrame(() => {
      thread.scrollTop = thread.scrollHeight;
    });
  }
}

function getThumbUrl(s) {
  if (thumbs.has(s.id)) return Promise.resolve(thumbs.get(s.id));
  return fetchBlob(s).then((b) => {
    const u = URL.createObjectURL(b);
    thumbs.set(s.id, u);
    return u;
  });
}

let activeLightbox = null;
function closeImagePreview() {
  if (!activeLightbox) return;
  const el = activeLightbox;
  activeLightbox = null;
  el.classList.remove("open");
  document.removeEventListener("keydown", el._escHandler);
  setTimeout(() => el.remove(), 220);
}

function openImagePreview(s) {
  if (activeLightbox) closeImagePreview();
  const who = s.mine ? "You" : (s.from && (s.from.name || "@" + s.from.username)) || "Photo";
  const subParts = [fmtDateTime(s.createdAt)];
  if (s.size) subParts.push(fmtSize(s.size));

  const imgEl = h("img", {
    class: "lb-img",
    alt: s.fileName || "image",
  });
  let zoomed = false;
  imgEl.onclick = (e) => {
    e.stopPropagation();
    zoomed = !zoomed;
    if (zoomed) {
      const rect = imgEl.getBoundingClientRect();
      const ox = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const oy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      imgEl.style.transformOrigin = `${ox}% ${oy}%`;
      imgEl.classList.add("zoomed");
    } else {
      imgEl.classList.remove("zoomed");
    }
  };

  const spinner = h("div", { class: "spin lb-spin" });
  const stage = h(
    "div",
    {
      class: "lb-stage",
      onclick: () => closeImagePreview(),
    },
    spinner,
    imgEl,
  );

  let currentBlob = blobCache.get(s.id) || null;
  const ensureBlob = async () => {
    if (currentBlob) return currentBlob;
    currentBlob = await fetchBlob(s);
    return currentBlob;
  };

  const header = h(
    "div",
    { class: "lb-head", onclick: (e) => e.stopPropagation() },
    h(
      "div",
      { class: "lb-title" },
      h("div", { class: "lb-name" }, who),
      h("div", { class: "lb-sub" }, subParts.join(" · ")),
    ),
    h(
      "button",
      {
        class: "lb-close",
        title: "Close (Esc)",
        onclick: () => closeImagePreview(),
      },
      icon("x", 18),
    ),
  );

  const footer = h(
    "div",
    { class: "lb-foot", onclick: (e) => e.stopPropagation() },
    h(
      "button",
      {
        class: "lb-btn",
        onclick: async () => {
          try {
            saveBlob(await ensureBlob(), s.fileName || "image.png");
            toast("Saved image", "ok");
          } catch (e) {
            err(e);
          }
        },
      },
      icon("download", 15),
      "Save",
    ),
    h(
      "button",
      {
        class: "lb-btn ghost",
        onclick: () => {
          const qs = new URLSearchParams({
            id: s.id,
            name: s.fileName || "image.png",
            size: String(s.size || 0),
          });
          chrome.tabs.create({ url: chrome.runtime.getURL("photo.html?" + qs.toString()) });
        },
      },
      icon("open", 15),
      "Open full",
    ),
  );

  const caption = s.text ? h("div", { class: "lb-caption", onclick: (e) => e.stopPropagation() }, s.text) : null;
  const overlay = h("div", { class: "lightbox", role: "dialog", "aria-modal": "true" }, header, stage, caption, footer);
  overlay._escHandler = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeImagePreview();
    }
  };
  document.addEventListener("keydown", overlay._escHandler);
  document.body.append(overlay);
  activeLightbox = overlay;

  requestAnimationFrame(() => overlay.classList.add("open"));

  if (thumbs.has(s.id)) {
    imgEl.src = thumbs.get(s.id);
    spinner.remove();
  } else {
    getThumbUrl(s)
      .then((u) => {
        imgEl.src = u;
        spinner.remove();
      })
      .catch((e) => {
        spinner.remove();
        toast("Couldn't load image", "bad");
        closeImagePreview();
        err(e);
      });
  }
}

function chatBubble(s, grouped = false) {
  const bubbleBody = [];
  const isImg = s.kind === "file" && (s.mimeType || "").startsWith("image/");
  const isCard = s.kind !== "text";
  if (s.kind === "text") {
    bubbleBody.push(document.createTextNode(s.text || ""));
  } else if (s.kind === "link") {
    bubbleBody.push(
      h(
        "div",
        { class: "linkcard", style: "cursor:pointer", onclick: () => chrome.tabs.create({ url: s.text }) },
        icon("link", 16),
        h("div", { class: "t" }, h("div", { style: "font-weight:600" }, host(s.text)), h("div", { class: "small" }, s.text)),
        icon("open", 13),
      ),
    );
  } else if (isImg) {
    const imgWrap = h("div", {
      class: "img-bubble-wrap",
      title: "Click to preview",
      onclick: () => {
        if (!s.pending) openImagePreview(s);
      },
    });
    const img = h("img", { class: "thumb", alt: s.fileName || "image" });
    imgWrap.append(img);
    if (s.size) {
      imgWrap.append(h("span", { class: "img-size-pill" }, fmtSize(s.size)));
    }
    if (thumbs.has(s.id)) {
      img.src = thumbs.get(s.id);
    } else if (s.previewUrl) {
      img.src = s.previewUrl;
    } else if (s.size < 12 * 1024 * 1024) {
      getThumbUrl(s)
        .then((u) => {
          img.src = u;
        })
        .catch(() => {
          imgWrap.replaceChildren(
            h(
              "div",
              { class: "linkcard" },
              icon("file", 16),
              h("div", { class: "t" }, h("div", { style: "font-weight:600" }, s.fileName || "image"), h("div", { class: "small" }, fmtSize(s.size))),
            ),
          );
        });
    }
    bubbleBody.push(imgWrap);
    if (s.text) bubbleBody.push(h("div", { class: "caption" }, s.text));
  } else {
    bubbleBody.push(
      h(
        "div",
        {
          class: "linkcard",
          style: "cursor:pointer",
          onclick: async () => {
            if (!s.pending) saveBlob(await fetchBlob(s), s.fileName);
          },
        },
        icon("file", 16),
        h("div", { class: "t" }, h("div", { style: "font-weight:600" }, s.fileName || "file"), h("div", { class: "small" }, fmtSize(s.size))),
      ),
    );
    if (s.text) bubbleBody.push(h("div", { class: "caption" }, s.text));
  }

  const actions = [];
  if (!s.pending && s.kind === "link") {
    actions.push(h("button", { onclick: () => chrome.tabs.create({ url: s.text }) }, "Open"));
  }
  if (!s.pending && s.kind === "file") {
    actions.push(h("button", { onclick: async () => saveBlob(await fetchBlob(s), s.fileName) }, "Save"));
  }
  if (!s.pending && !s.failed) {
    const deleteShare = async (scope) => {
      const prevInbox = S.inbox;
      const prevSent = S.sent;
      S.inbox = S.inbox.filter((x) => x.id !== s.id);
      S.sent = S.sent.filter((x) => x.id !== s.id);
      S.sigs.chatThread = null;
      S.sigs.chatList = null;
      S.sigs.inbox = null;
      renderAll();
      try {
        await api(`/shares/${s.id}?scope=${scope}`, { method: "DELETE" });
        chrome.storage.local.set({ cachedInbox: S.inbox, cachedSent: S.sent }).catch(() => {});
        toast(scope === "everyone" ? "Deleted for everyone" : "Deleted for you");
      } catch (e) {
        S.inbox = prevInbox;
        S.sent = prevSent;
        S.sigs.chatThread = null;
        S.sigs.chatList = null;
        S.sigs.inbox = null;
        renderAll();
        err(e);
      }
    };

    let armed = false;
    let armTimer = null;
    let delBtn;
    const delWrap = h("span", { style: "display:inline-flex;align-items:center;gap:2px" });
    const resetDel = () => {
      armed = false;
      clearTimeout(armTimer);
      if (delBtn) delWrap.replaceChildren(delBtn);
    };
    delBtn = h("button", {
      class: "del",
      title: s.mine ? "Delete for you or everyone" : "Delete from your chat",
      onclick: () => {
        if (!s.mine) {
          if (!armed) {
            armed = true;
            delBtn.textContent = "Remove?";
            armTimer = setTimeout(() => {
              armed = false;
              delBtn.textContent = "Delete";
            }, 3000);
            return;
          }
          deleteShare("me");
          return;
        }
        delWrap.replaceChildren(
          h("button", { onclick: () => deleteShare("me") }, "For me"),
          h("button", { class: "del", onclick: () => deleteShare("everyone") }, "For everyone"),
        );
        armTimer = setTimeout(resetDel, 4000);
      },
    }, "Delete");
    delWrap.append(delBtn);
    actions.push(delWrap);
  }

  const stateClass = s.pending ? " pending" : s.failed ? " failed" : "";
  const isNewClass = S.lastNewId && s.id === S.lastNewId ? " is-new" : "";
  const statusTick = s.mine
    ? h("span", { class: "status-tick" + (s.failed ? " bad" : "") }, s.failed ? "Failed" : s.pending ? "…" : "✓")
    : null;

  return h(
    "div",
    { class: `bubble-row ${s.mine ? "me" : "them"}${grouped ? " grouped" : ""}${stateClass}${isNewClass}` },
    h("div", { class: `bubble ${isImg ? "img-b" : isCard ? "card-b" : "text-b"}` }, bubbleBody),
    h(
      "div",
      { class: "bubble-meta" },
      h("span", {}, fmtTime(s.createdAt)),
      statusTick,
      actions.length ? h("div", { class: "bubble-actions" }, actions) : null,
    ),
  );
}

function friendName() {
  const f = S.friends.find((x) => x.id === S.to);
  return f ? "@" + f.username : "";
}

async function postShare({ text, file, toUserId }) {
  const target = toUserId || S.to;
  if (!target) throw new Error("Pick a friend first");
  if (file) {
    return await uploadFileDirect(target, file, text);
  }
  // Fast JSON path (skips FormData multipart overhead + uses single DB friend lookup)
  return await api("/shares", {
    method: "POST",
    body: { toUserId: target, text: text || "" },
    retry: true,
  });
}

async function sendAndRefresh({ text, file }) {
  const target = S.to;
  const friend = S.friends.find((x) => x.id === target);
  if (!target || !friend) throw new Error("Pick a friend first");

  // Play crisp Apple-style send pop instantly on gesture (0ms latency)
  playSendSound();

  // Notify background worker that Beam is actively sending (keeps reply polling snappy)
  chrome.runtime.sendMessage({ type: "wake" }).catch(() => {});

  // WhatsApp-style optimistic bubble — appears in 0 ms!
  const tmpId = "tmp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  const isImgFile = Boolean(file && (file.type || "").startsWith("image/"));
  const previewUrl = isImgFile ? URL.createObjectURL(file) : null;
  const kind = file ? "file" : /^https?:\/\/\S+$/i.test((text || "").trim()) ? "link" : "text";
  const tmpShare = {
    id: tmpId,
    seq: Number.MAX_SAFE_INTEGER,
    kind,
    text: text || null,
    fileName: file ? file.name || "file" : null,
    mimeType: file ? file.type || "application/octet-stream" : null,
    size: file ? file.size : 0,
    previewUrl,
    read: true,
    pending: true,
    createdAt: new Date().toISOString(),
    from: S.user,
    to: friend,
  };
  S.lastNewId = tmpId;
  S.sent = [tmpShare, ...S.sent];
  S.sigs.chatThread = null;
  S.sigs.chatList = null;
  if (file || kind === "link") S.sigs.inbox = null;
  renderAll();
  if (S.chatOpen) {
    const thread = $("#chat-thread");
    if (thread) requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
  }

  try {
    const res = await postShare({ text, file, toUserId: target });
    if (res && res.share) {
      if (previewUrl) thumbs.set(res.share.id, previewUrl);
      S.sent = [res.share, ...S.sent.filter((x) => x.id !== tmpId && x.id !== res.share.id)];
      chrome.storage.local.set({ cachedSent: S.sent.filter((x) => !x.pending) }).catch(() => {});
    } else {
      S.sent = S.sent.filter((x) => x.id !== tmpId);
      refresh();
    }
    S.sigs.chatThread = null;
    S.sigs.chatList = null;
    if (file || kind === "link") S.sigs.inbox = null;
    renderAll();
  } catch (e) {
    S.sent = S.sent.map((x) => (x.id === tmpId ? { ...x, pending: false, failed: true } : x));
    S.sigs.chatThread = null;
    renderAll();
    err(e);
  }
}

function renderFiles() {
  const box = $("#files");
  box.replaceChildren();
  box.classList.toggle("hidden", !S.files.length);
  const sendBtn = $("#send");
  if (sendBtn) sendBtn.classList.toggle("ready", Boolean($("#msg")?.value.trim() || S.files.length));
  S.files.forEach((f, i) =>
    box.append(
      h(
        "span",
        { class: "filechip" },
        icon("file", 14),
        h("b", {}, f.name),
        h("span", { class: "small" }, fmtSize(f.size)),
        h("button", { class: "iconbtn", style: "width:22px;height:22px", onclick: () => { S.files.splice(i, 1); renderFiles(); } }, icon("x", 14)),
      ),
    ),
  );
}

function addFiles(list) {
  for (const f of list) {
    if (f.size > 25 * 1024 * 1024) toast(f.name + " is over 25 MB", "bad");
    else S.files.push(f);
  }
  renderFiles();
  if (S.files.length && S.to && !S.chatOpen && S.friends.some((x) => x.id === S.to)) {
    openChat(S.to);
  } else if (S.tab !== "send") {
    setTab("send");
  }
}

function setupSend() {
  $("#file-input").onchange = (e) => {
    addFiles(Array.from(e.target.files));
    e.target.value = "";
  };
  $("#a-file").onclick = () => $("#file-input").click();

  $("#a-clip").onclick = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          await sendAndRefresh({ file: new File([blob], "clipboard." + (imgType.split("/")[1] || "png"), { type: imgType }) });
          return toast("Clipboard image sent to " + friendName());
        }
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          if (text.trim()) {
            await sendAndRefresh({ text });
            return toast("Clipboard sent to " + friendName());
          }
        }
      }
      toast("Your clipboard is empty", "bad");
    } catch (e) {
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) return toast("Your clipboard is empty", "bad");
        await sendAndRefresh({ text });
        toast("Clipboard sent to " + friendName());
      } catch {
        err(e);
      }
    }
  };

  $("#a-tab").onclick = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !/^https?:/.test(tab.url || "")) return toast("Open a web page first", "bad");
    try {
      await sendAndRefresh({ text: tab.url });
      toast("Tab sent to " + friendName());
    } catch (e) {
      err(e);
    }
  };

  $("#a-screen").onclick = () => {
    const f = S.friends.find((x) => x.id === S.to);
    if (f) startScreen(f);
  };

  const updateSendBtnState = () => {
    const hasContent = Boolean($("#msg").value.trim() || S.files.length);
    $("#send").classList.toggle("ready", hasContent);
  };

  const send = async () => {
    const text = $("#msg").value.trim();
    const files = S.files.slice();
    if (!text && !files.length) return;
    // Clear composer instantly (WhatsApp feel!)
    $("#msg").value = "";
    $("#msg").style.height = "";
    S.files = [];
    renderFiles();
    updateSendBtnState();

    if (files.length) {
      let first = true;
      for (const file of files) {
        sendAndRefresh({ file, text: first ? text : "" });
        first = false;
      }
    } else {
      sendAndRefresh({ text });
    }
  };
  $("#send").onclick = send;
  const msgEl = $("#msg");
  msgEl.addEventListener("input", () => {
    msgEl.style.height = "auto";
    msgEl.style.height = Math.min(msgEl.scrollHeight, 92) + "px";
    updateSendBtnState();
  });
  updateSendBtnState();
  msgEl.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  // paste images / files
  document.addEventListener("paste", (e) => {
    const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
    if (files.length && S.tab === "send") {
      e.preventDefault();
      addFiles(files);
    }
  });
  // drag & drop
  let depth = 0;
  document.addEventListener("dragenter", (e) => {
    e.preventDefault();
    depth++;
    $("#dropzone").classList.remove("hidden");
  });
  document.addEventListener("dragleave", () => {
    if (--depth <= 0) {
      depth = 0;
      $("#dropzone").classList.add("hidden");
    }
  });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    $("#dropzone").classList.add("hidden");
    addFiles(Array.from(e.dataTransfer.files));
  });
}

function startScreen(f) {
  chrome.tabs.create({
    url: chrome.runtime.getURL(`screen.html?to=${encodeURIComponent(f.id)}&name=${encodeURIComponent(f.username)}`),
  });
}

/* ================= SHARED VAULT (compact files, photos & links) ================= */
function setupInbox() {
  S.box = "all";
  const set = (filter) => {
    S.box = filter;
    $("#seg-all").classList.toggle("on", filter === "all");
    $("#seg-files").classList.toggle("on", filter === "file");
    $("#seg-links").classList.toggle("on", filter === "link");
    S.sigs.inbox = null;
    renderInbox();
  };
  $("#seg-all").onclick = () => set("all");
  $("#seg-files").onclick = () => set("file");
  $("#seg-links").onclick = () => set("link");
}

async function markRead(fromUserId) {
  const matcher = (s) => !s.read && (!fromUserId || (s.from && s.from.id === fromUserId));
  if (!S.inbox.some(matcher)) return;
  S.inbox.forEach((s) => {
    if (matcher(s)) s.read = true;
  });
  chrome.storage.local.set({ cachedInbox: S.inbox }).catch(() => {});
  const remaining = S.inbox.filter((s) => !s.read).length;
  setExtensionBadge(remaining + S.incoming.length);
  badge("#b-inbox", remaining);
  try {
    await api("/shares/read", {
      method: "POST",
      body: fromUserId ? { fromUserId } : {},
    });
  } catch {}
}

async function fetchBlob(share) {
  if (blobCache.has(share.id)) return blobCache.get(share.id);
  const res = await api(`/shares/${share.id}/file`, { raw: true });
  const blob = await res.blob();
  if (blobCache.size > 40) {
    const first = blobCache.keys().next().value;
    if (first !== undefined) blobCache.delete(first);
  }
  blobCache.set(share.id, blob);
  return blob;
}

function renderInbox() {
  const box = $("#inbox-list");
  if (!box) return;
  box.replaceChildren();
  box.className = "";

  const merged = [
    ...S.inbox.map((s) => ({ ...s, mine: false })),
    ...S.sent.map((s) => ({ ...s, mine: true })),
  ]
    .filter((s) => s.kind === "file" || s.kind === "link")
    .filter((s) => S.box === "all" || s.kind === S.box)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  if (!merged.length) {
    box.append(
      h(
        "div",
        { class: "empty" },
        h("h2", {}, S.box === "file" ? "No files yet" : S.box === "link" ? "No links yet" : "Nothing shared yet"),
        h("p", {}, "Files, photos and links from your chats appear here neatly."),
      ),
    );
    return;
  }

  const photos = merged.filter((s) => s.kind === "file" && (s.mimeType || "").startsWith("image/") && s.size < 8 * 1024 * 1024);
  const rest = merged.filter((s) => !photos.includes(s));

  if (photos.length && (S.box === "all" || S.box === "file")) {
    const grid = h("div", { class: "photo-grid" });
    for (const s of photos) {
      const tile = h("div", { class: "photo-tile", title: s.fileName || "image" });
      const img = h("img", { alt: "" });
      tile.append(img);
      if (thumbs.has(s.id)) img.src = thumbs.get(s.id);
      else
        fetchBlob(s)
          .then((b) => {
            const u = URL.createObjectURL(b);
            thumbs.set(s.id, u);
            img.src = u;
          })
          .catch(() => {});

      const delBtn = h("button", {
        class: "del",
        title: "Remove for you",
        onclick: (e) => {
          e.stopPropagation();
          removeVaultShare(s);
        },
      }, icon("trash", 12));
      tile.append(
        h(
          "div",
          { class: "tile-ov" },
          h("button", {
            title: "Download",
            onclick: async (e) => {
              e.stopPropagation();
              saveBlob(await fetchBlob(s), s.fileName);
            },
          }, icon("download", 12)),
          delBtn,
        ),
      );
      tile.onclick = () => openImagePreview(s);
      grid.append(tile);
    }
    box.append(grid);
  }

  if (rest.length) {
    const listWrap = h("div", { class: "vault-list" });
    for (const s of rest) listWrap.append(vaultRow(s));
    box.append(listWrap);
  }
}

async function removeVaultShare(s) {
  const prevInbox = S.inbox;
  const prevSent = S.sent;
  S.inbox = S.inbox.filter((x) => x.id !== s.id);
  S.sent = S.sent.filter((x) => x.id !== s.id);
  S.sigs.inbox = null;
  S.sigs.chatThread = null;
  S.sigs.chatList = null;
  renderAll();
  try {
    await api(`/shares/${s.id}?scope=me`, { method: "DELETE" });
    chrome.storage.local.set({ cachedInbox: S.inbox, cachedSent: S.sent }).catch(() => {});
    toast("Removed for you", "ok");
  } catch (e) {
    S.inbox = prevInbox;
    S.sent = prevSent;
    S.sigs.inbox = null;
    S.sigs.chatThread = null;
    S.sigs.chatList = null;
    renderAll();
    err(e);
  }
}

function vaultRow(s) {
  const other = s.mine ? s.to : s.from;
  const isImg = s.kind === "file" && (s.mimeType || "").startsWith("image/");
  const iconBox = h("div", {
    class: "vault-icon",
    style: isImg ? "cursor:zoom-in" : "",
    onclick: isImg ? () => openImagePreview(s) : null,
  });

  if (isImg && s.size < 8 * 1024 * 1024) {
    const img = h("img", { alt: "" });
    iconBox.append(img);
    if (thumbs.has(s.id)) img.src = thumbs.get(s.id);
    else
      fetchBlob(s)
        .then((b) => {
          const u = URL.createObjectURL(b);
          thumbs.set(s.id, u);
          img.src = u;
        })
        .catch(() => iconBox.replaceChildren(icon("file", 16)));
  } else {
    iconBox.append(icon(s.kind === "link" ? "link" : "file", 16));
  }

  const title = s.kind === "link" ? shortLink(s.text) : s.fileName || "file";
  const whoLabel = (s.mine ? "To " : "") + (other ? "@" + other.username : "Unknown");
  const sizePart = s.kind === "file" ? ` · ${fmtSize(s.size)}` : "";
  const meta = `${whoLabel}${sizePart} · ${fmtChatTime(s.createdAt)}`;

  const acts = h("div", { class: "vault-actions" });
  if (s.kind === "link") {
    acts.append(
      h("button", {
        class: "iconbtn",
        title: "Copy link",
        onclick: async () => {
          const ok = await copyText(s.text);
          toast(ok ? "Copied to clipboard" : "Couldn't copy", ok ? "ok" : "bad");
        },
      }, icon("copy", 15)),
      h("button", { class: "iconbtn", title: "Open link", onclick: () => chrome.tabs.create({ url: s.text }) }, icon("open", 15)),
    );
  } else {
    if (isImg) {
      acts.append(
        h("button", { class: "iconbtn", title: "Copy image", onclick: async () => { await copyImageBlob(await fetchBlob(s)); toast("Image copied"); } }, icon("copy", 15)),
      );
    }
    acts.append(
      h("button", { class: "iconbtn", title: "Download", onclick: async () => saveBlob(await fetchBlob(s), s.fileName) }, icon("download", 15)),
    );
  }
  let vaultArmed = false;
  let vaultTimer = null;
  const vaultDel = h("button", {
    class: "iconbtn danger",
    title: "Remove from your Shared list",
    style: "width:28px;height:28px",
    onclick: async () => {
      if (!vaultArmed) {
        vaultArmed = true;
        vaultDel.textContent = "×?";
        vaultDel.style.fontSize = "11px";
        vaultTimer = setTimeout(() => {
          vaultArmed = false;
          vaultDel.replaceChildren(icon("trash", 14));
          vaultDel.style.cssText = "width:28px;height:28px";
        }, 3000);
        return;
      }
      clearTimeout(vaultTimer);
      const prevInbox = S.inbox;
      const prevSent = S.sent;
      S.inbox = S.inbox.filter((x) => x.id !== s.id);
      S.sent = S.sent.filter((x) => x.id !== s.id);
      S.sigs.inbox = null;
      S.sigs.chatThread = null;
      S.sigs.chatList = null;
      renderAll();
      try {
        await api(`/shares/${s.id}?scope=me`, { method: "DELETE" });
        chrome.storage.local.set({ cachedInbox: S.inbox, cachedSent: S.sent }).catch(() => {});
        toast("Removed for you");
      } catch (e) {
        S.inbox = prevInbox;
        S.sent = prevSent;
        S.sigs.inbox = null;
        S.sigs.chatThread = null;
        S.sigs.chatList = null;
        renderAll();
        err(e);
      }
    },
  }, icon("trash", 14));
  acts.append(vaultDel);

  return h(
    "div",
    { class: "vault-row" },
    iconBox,
    h(
      "div",
      {
        class: "grow",
        style: isImg ? "cursor:zoom-in" : "",
        onclick: isImg ? () => openImagePreview(s) : null,
      },
      h("div", { class: "vt" }, title),
      h("div", { class: "vm" }, meta),
    ),
    acts,
  );
}

function pill(ic, label, fn, fill) {
  return h(
    "button",
    {
      class: "pill" + (fill ? " fill" : ""),
      onclick: async () => {
        try {
          await fn();
        } catch (e) {
          err(e);
        }
      },
    },
    icon(ic, 15),
    label,
  );
}

/* ================= FRIENDS ================= */
function setupFriends() {
  let t;
  $("#search").oninput = (e) => {
    clearTimeout(t);
    const q = e.target.value.trim();
    if (q.length < 2) return ($("#search-results").replaceChildren());
    t = setTimeout(async () => {
      try {
        const { users } = await api("/users/search?q=" + encodeURIComponent(q));
        renderSearch(users, q);
      } catch (er) {
        err(er);
      }
    }, 280);
  };

  $("#new-code").onclick = async () => {
    try {
      S.code = await api("/friends/code", { method: "POST" });
      tickCode();
    } catch (e) {
      err(e);
    }
  };
  const redeem = async () => {
    const code = $("#code-input").value.trim();
    if (!/^\d{4}$/.test(code)) return toast("Enter the 4-digit code", "bad");
    try {
      const { friend } = await api("/friends/code/redeem", { method: "POST", body: { code } });
      $("#code-input").value = "";
      toast("Connected with @" + friend.username);
      S.sigs.friendsTab = null;
      refresh();
    } catch (e) {
      err(e);
    }
  };
  $("#redeem").onclick = redeem;
  $("#code-input").oninput = (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4);
    if (e.target.value.length === 4) redeem();
  };
}

async function loadCode() {
  try {
    const c = await api("/friends/code");
    if (c.code) S.code = c;
    else S.code = await api("/friends/code", { method: "POST" });
  } catch {}
  tickCode();
}

function tickCode() {
  if (S.tab !== "friends") return;
  const c = S.code;
  if (!c || !c.code) return;
  const left = Math.floor((new Date(c.expiresAt).getTime() - Date.now()) / 1000);
  if (left <= 0) {
    $("#mycode").textContent = "••••";
    $("#code-timer").textContent = "Expired";
    if (!S.codeBusy) {
      S.codeBusy = true;
      api("/friends/code", { method: "POST" })
        .then((n) => (S.code = n))
        .catch(() => {})
        .finally(() => (S.codeBusy = false));
    }
    return;
  }
  $("#mycode").textContent = c.code;
  $("#code-timer").textContent = `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

function personRow(u, ...actions) {
  return h(
    "div",
    { class: "row" },
    avatar(u, 38, true),
    h("div", { class: "grow" }, h("div", { class: "name" }, u.name || "@" + u.username), h("div", { class: "meta" }, "@" + u.username + (u.online ? " · online" : ""))),
    actions,
  );
}

function renderSearch(users, q) {
  const box = $("#search-results");
  box.replaceChildren();
  if (!users.length) {
    box.append(h("div", { class: "small", style: "padding:10px 4px" }, `No one found for “${q}”.`));
    return;
  }
  for (const u of users) {
    let action;
    if (u.relation === "friend") action = h("span", { class: "small" }, "Friends");
    else if (u.relation === "sent") action = h("span", { class: "small" }, "Requested");
    else if (u.relation === "received")
      action = h("button", { class: "btn sm", onclick: () => respond(u.friendshipId, true) }, "Accept");
    else
      action = h(
        "button",
        {
          class: "btn sm",
          onclick: async (e) => {
            try {
              await api("/friends", { method: "POST", body: { userId: u.id } });
              e.target.replaceWith(h("span", { class: "small" }, "Requested"));
              S.sigs.friendsTab = null;
              refresh();
            } catch (er) {
              err(er);
            }
          },
        },
        "Add",
      );
    box.append(personRow(u, action));
  }
}

async function respond(id, accept) {
  try {
    await api("/friends/respond", { method: "POST", body: { id, accept } });
    toast(accept ? "You're now friends" : "Request declined");
    S.sigs.friendsTab = null;
    $("#search").value = "";
    $("#search-results").replaceChildren();
    refresh();
  } catch (e) {
    err(e);
  }
}

function renderFriends() {
  $("#requests-wrap").classList.toggle("hidden", !S.incoming.length);
  $("#outgoing-wrap").classList.toggle("hidden", !S.outgoing.length);

  const req = $("#requests");
  req.replaceChildren(
    ...S.incoming.map((u) =>
      personRow(
        u,
        h("button", { class: "btn sm", onclick: () => respond(u.friendshipId, true) }, "Accept"),
        h("button", { class: "iconbtn", title: "Decline", onclick: () => respond(u.friendshipId, false) }, icon("x", 18)),
      ),
    ),
  );

  const out = $("#outgoing");
  out.replaceChildren(
    ...S.outgoing.map((u) =>
      personRow(u, h("button", { class: "btn ghost sm", onclick: () => removeFriend(u.friendshipId) }, "Cancel")),
    ),
  );

  const fr = $("#friends");
  fr.replaceChildren();
  if (!S.friends.length) {
    fr.append(h("div", { class: "small", style: "padding:10px 4px" }, "No friends yet — search a name above or share your code."));
  }
  for (const f of S.friends) {
    let armed = false;
    const rm = h("button", {
      class: "iconbtn danger",
      title: "Remove friend",
      onclick: () => {
        if (!armed) {
          armed = true;
          rm.replaceChildren("Sure?");
          rm.style.width = "auto";
          rm.style.padding = "0 8px";
          rm.style.fontSize = "12px";
          setTimeout(() => {
            armed = false;
            rm.replaceChildren(icon("trash", 17));
            rm.style.cssText = "";
          }, 3000);
          return;
        }
        removeFriend(f.friendshipId);
      },
    }, icon("trash", 17));
    fr.append(
      personRow(
        f,
        h("button", { class: "iconbtn", title: "Open chat", onclick: () => openChat(f.id) }, icon("chat", 18)),
        h("button", { class: "iconbtn", title: "Share screen", onclick: () => startScreen(f) }, icon("screen", 18)),
        rm,
      ),
    );
  }
}

async function removeFriend(id) {
  try {
    await api("/friends/" + id, { method: "DELETE" });
    S.sigs.friendsTab = null;
    chrome.runtime.sendMessage({ type: "menus" }).catch(() => {});
    refresh();
  } catch (e) {
    err(e);
  }
}

/* ================= ME ================= */
function setupMe() {
  const u = S.user;
  $("#profile").replaceChildren(
    avatar(u, 72),
    h("div", { class: "nm" }, u.name || "@" + u.username),
    h("div", { class: "small" }, u.email),
    h("span", { class: "tag" }, u.verified ? "✓ Verified with Google" : "Quick sign-in"),
  );
  $("#me-username").value = u.username || "";
  $("#version-note").textContent = "v" + chrome.runtime.getManifest().version;
  $("#btn-check-update").onclick = async () => {
    const btn = $("#btn-check-update");
    btn.disabled = true;
    btn.textContent = "Checking…";
    const info = await checkForUpdate();
    S.update = info;
    renderUpdateBanner();
    btn.disabled = false;
    btn.textContent = "Check for updates";
    if (info) toast(`Beam v${info.version} is available`, "ok");
    else toast("You're up to date", "ok");
  };

  $("#me-save").onclick = async () => {
    $("#me-err").textContent = "";
    try {
      const { user } = await api("/me", { method: "PATCH", body: { username: $("#me-username").value.trim() } });
      S.user = user;
      await chrome.storage.local.set({
        user,
        lastUser: { name: user.name, username: user.username, email: user.email },
      });
      toast("Name updated", "ok");
    } catch (e) {
      $("#me-err").textContent = e.message;
    }
  };
  $("#signout").onclick = async () => {
    await signOut();
    location.reload();
  };
}

boot();
