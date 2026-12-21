import { api, signOut, uploadFileDirect, API_BASE, GOOGLE } from "./api.js";
import { h, icon, avatar, toast, timeAgo, fmtSize, copyImageBlob, saveBlob, sig, host } from "./ui.js";

const $ = (s) => document.querySelector(s);
const S = {
  user: null,
  friends: [],
  incoming: [],
  outgoing: [],
  inbox: [],
  sent: [],
  calls: [],
  tab: "send",
  to: null,
  files: [],
  box: "inbox",
  code: null,
  sigs: {},
};
const thumbs = new Map();

function show(id) {
  for (const s of document.querySelectorAll(".screen")) s.classList.toggle("hidden", s.id !== id);
}
const err = (e) => toast(e && e.message ? e.message : String(e), "bad");

/* ================= boot ================= */
async function boot() {
  for (const el of document.querySelectorAll("[data-i]")) el.replaceWith(icon(el.dataset.i, 22));
  $("#a-clip").append(icon("clip", 22), "Clipboard");
  $("#a-tab").append(icon("tab", 22), "This tab");
  $("#a-file").append(icon("attach", 22), "File");
  $("#a-screen").append(icon("screen", 22), "Screen");

  setupLogin();
  const { token, user: cachedUser, cachedFriends } = await chrome.storage.local.get(["token", "user", "cachedFriends"]);
  if (!token) return show("v-login");

  // Render immediately from cache so opening the popup feels instant
  if (Array.isArray(cachedFriends)) S.friends = cachedFriends;
  if (cachedUser) {
    S.user = cachedUser;
    enter();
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
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = "Signing in…";
    $("#login-err").textContent = "";
    try {
      // Delegate to background service worker so closing the popup during
      // Google's account chooser does NOT abort the login request.
      const res = await chrome.runtime.sendMessage({
        type: "login",
        manualEmail: $("#manual-email").value,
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
      btn.textContent = loginLabel;
    }
  };

  // username
  const inp = $("#username-input");
  inp.oninput = () => {
    const cleaned = inp.value.trim().replace(/^@/, "").toLowerCase();
    const ok = /^[a-z0-9_.]{3,20}$/.test(cleaned);
    $("#username-hint").textContent = ok ? "Looks good" : "3–20 letters, numbers, . or _";
  };
  const save = async () => {
    $("#username-err").textContent = "";
    const cleaned = inp.value.trim().replace(/^@/, "").toLowerCase().replace(/[^a-z0-9_.]/g, "");
    inp.value = cleaned;
    const saveBtn = $("#btn-username");
    saveBtn.disabled = true;
    try {
      const { user } = await api("/me", { method: "PATCH", body: { username: cleaned } });
      S.user = user;
      await chrome.storage.local.set({ user });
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
  $("#top-avatar").onclick = () => setTab("me");
  $("#go-friends").onclick = () => setTab("friends");

  setupSend();
  setupInbox();
  setupFriends();
  setupMe();

  chrome.storage.local.get("activeFriend").then((r) => {
    if (r.activeFriend) S.to = r.activeFriend;
    renderChips();
  });
  // Render cached avatar & send-tab state immediately on frame 1 (zero flash)
  if (S.user) $("#top-avatar").replaceChildren(avatar(S.user, 30));
  if (Array.isArray(S.friends)) renderChips();
  setInterval(refresh, 3000);
  setInterval(tickCode, 1000);
}

function setTab(t) {
  S.tab = t;
  for (const b of document.querySelectorAll(".tabbar button")) b.classList.toggle("on", b.dataset.tab === t);
  $("#top-avatar").style.outline = t === "me" ? "2px solid var(--fg)" : "none";
  $("#top-avatar").style.outlineOffset = "2px";
  for (const id of ["send", "inbox", "friends", "me"]) $("#tab-" + id).classList.toggle("hidden", id !== t);
  if (t === "inbox") {
    renderInbox();
    markRead();
  }
  if (t === "friends") loadCode();
  if (t === "send") $("#msg").focus();
}

async function refresh() {
  try {
    const reqs = [api("/friends"), api("/shares?box=" + S.box), api("/sync?since=-1")];
    const [f, boxData, sync] = await Promise.all(reqs);
    S.friends = f.friends;
    S.incoming = f.incoming;
    S.outgoing = f.outgoing;
    S.calls = sync.calls;
    if (S.box === "inbox") S.inbox = boxData.shares;
    else S.sent = boxData.shares;
    if (S.box !== "inbox") {
      S.inbox = (await api("/shares?box=inbox")).shares;
    }
    if (!S.to || !S.friends.find((x) => x.id === S.to)) S.to = S.friends[0] ? S.friends[0].id : null;
    chrome.storage.local.set({ cachedFriends: S.friends }).catch(() => {});
    renderAll();
    if (S.tab === "inbox" && S.box === "inbox") markRead();
  } catch (e) {
    if (e.status === 401) location.reload();
  }
}

function changed(key, value) {
  const s = sig(value);
  if (S.sigs[key] === s) return false;
  S.sigs[key] = s;
  return true;
}

function renderAll() {
  if (changed("chips", [S.friends.map((f) => [f.id, f.username, f.online]), S.to])) renderChips();
  if (changed("inbox", [S.box, S.box === "inbox" ? S.inbox : S.sent])) renderInbox();
  if (changed("friendsTab", [S.friends, S.incoming, S.outgoing])) renderFriends();
  if (changed("banner", S.calls)) renderBanner();
  const unread = S.inbox.filter((s) => !s.read).length;
  badge("#b-inbox", S.tab === "inbox" ? 0 : unread);
  badge("#b-friends", S.incoming.length);
  $("#top-avatar").replaceChildren(avatar(S.user, 30));
  $("#send-empty").classList.toggle("hidden", S.friends.length > 0);
  $("#composer").classList.toggle("hidden", S.friends.length === 0);
}

function badge(sel, n) {
  const el = $(sel);
  el.textContent = n;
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

/* ================= SEND ================= */
function renderChips() {
  const box = $("#chips");
  box.replaceChildren();
  for (const f of S.friends) {
    box.append(
      h(
        "button",
        {
          class: "chip" + (S.to === f.id ? " on" : ""),
          onclick: () => {
            S.to = f.id;
            chrome.storage.local.set({ activeFriend: f.id });
            S.sigs.chips = null;
            renderChips();
          },
        },
        avatar(f, 26, true),
        "@" + f.username,
      ),
    );
  }
}

function friendName() {
  const f = S.friends.find((x) => x.id === S.to);
  return f ? "@" + f.username : "";
}

async function postShare({ text, file }) {
  if (!S.to) throw new Error("Pick a friend first");
  if (file) {
    await uploadFileDirect(S.to, file, text);
    return;
  }
  const fd = new FormData();
  fd.set("toUserId", S.to);
  if (text) fd.set("text", text);
  await api("/shares", { method: "POST", form: fd });
}

function renderFiles() {
  const box = $("#files");
  box.replaceChildren();
  box.classList.toggle("hidden", !S.files.length);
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
  if (S.tab !== "send") setTab("send");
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
          await postShare({ file: new File([blob], "clipboard." + (imgType.split("/")[1] || "png"), { type: imgType }) });
          return toast("Clipboard image sent to " + friendName());
        }
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          if (text.trim()) {
            await postShare({ text });
            return toast("Clipboard sent to " + friendName());
          }
        }
      }
      toast("Your clipboard is empty", "bad");
    } catch (e) {
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) return toast("Your clipboard is empty", "bad");
        await postShare({ text });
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
      await postShare({ text: tab.url });
      toast("Tab sent to " + friendName());
    } catch (e) {
      err(e);
    }
  };

  $("#a-screen").onclick = () => {
    const f = S.friends.find((x) => x.id === S.to);
    if (f) startScreen(f);
  };

  const send = async () => {
    const text = $("#msg").value.trim();
    if (!text && !S.files.length) return;
    const btn = $("#send");
    btn.disabled = true;
    try {
      if (S.files.length) {
        let first = true;
        for (const file of S.files) {
          await postShare({ file, text: first ? text : "" });
          first = false;
        }
      } else await postShare({ text });
      toast("Sent to " + friendName());
      $("#msg").value = "";
      S.files = [];
      renderFiles();
    } catch (e) {
      err(e);
    } finally {
      btn.disabled = false;
    }
  };
  $("#send").onclick = send;
  $("#msg").onkeydown = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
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

/* ================= INBOX ================= */
function setupInbox() {
  const set = (box) => {
    S.box = box;
    $("#seg-inbox").classList.toggle("on", box === "inbox");
    $("#seg-sent").classList.toggle("on", box === "sent");
    S.sigs.inbox = null;
    refresh();
  };
  $("#seg-inbox").onclick = () => set("inbox");
  $("#seg-sent").onclick = () => set("sent");
}

async function markRead() {
  if (!S.inbox.some((s) => !s.read)) return;
  S.inbox.forEach((s) => (s.read = true));
  try {
    await api("/shares/read", { method: "POST" });
    chrome.action.setBadgeText({ text: S.incoming.length ? String(S.incoming.length) : "" });
  } catch {}
}

async function fetchBlob(share) {
  const res = await api(`/shares/${share.id}/file`, { raw: true });
  return await res.blob();
}

function renderInbox() {
  const box = $("#inbox-list");
  const list = S.box === "inbox" ? S.inbox : S.sent;
  box.replaceChildren();
  if (!list.length) {
    box.append(
      h("div", { class: "empty" }, h("h2", {}, S.box === "inbox" ? "Nothing yet" : "Nothing sent"), h("p", {}, S.box === "inbox" ? "Things your friends send you will show up here." : "Items you send will be listed here.")),
    );
    return;
  }
  for (const s of list) box.append(shareCard(s));
}

function shareCard(s) {
  const other = S.box === "inbox" ? s.from : s.to;
  const unread = S.box === "inbox" && !s.read;
  const body = [];

  if (s.kind === "text") {
    body.push(h("div", { class: "body" + (s.text.length < 160 ? " short" : "") }, s.text));
  } else if (s.kind === "link") {
    body.push(
      h(
        "div",
        { class: "linkcard" },
        icon("link", 20),
        h("div", { class: "t" }, h("div", { style: "font-weight:600" }, host(s.text)), h("div", { class: "small" }, s.text)),
      ),
    );
  } else {
    const isImg = (s.mimeType || "").startsWith("image/");
    if (isImg && s.size < 8 * 1024 * 1024) {
      const img = h("img", { class: "thumb", alt: s.fileName });
      body.push(img);
      if (thumbs.has(s.id)) img.src = thumbs.get(s.id);
      else
        fetchBlob(s)
          .then((b) => {
            const u = URL.createObjectURL(b);
            thumbs.set(s.id, u);
            img.src = u;
          })
          .catch(() => img.remove());
    }
    body.push(
      h(
        "div",
        { class: "linkcard" },
        icon("file", 20),
        h("div", { class: "t" }, h("div", { style: "font-weight:600" }, s.fileName), h("div", { class: "small" }, fmtSize(s.size))),
      ),
    );
    if (s.text) body.push(h("div", { class: "body short", style: "margin-top:8px" }, s.text));
  }

  const tools = [];
  if (s.kind === "text" || s.kind === "link")
    tools.push(pill("copy", "Copy", async () => {
      await navigator.clipboard.writeText(s.text);
      toast("Copied");
    }));
  if (s.kind === "link") tools.push(pill("open", "Open", () => chrome.tabs.create({ url: s.text }), true));
  if (s.kind === "file") {
    if ((s.mimeType || "").startsWith("image/"))
      tools.push(pill("copy", "Copy image", async () => {
        await copyImageBlob(await fetchBlob(s));
        toast("Image copied — paste it anywhere");
      }));
    tools.push(pill("download", "Save", async () => saveBlob(await fetchBlob(s), s.fileName), true));
  }
  tools.push(
    h("span", { style: "flex:1" }),
    h("button", {
      class: "iconbtn danger",
      title: "Delete",
      onclick: async () => {
        try {
          await api("/shares/" + s.id, { method: "DELETE" });
          S.sigs.inbox = null;
          refresh();
        } catch (e) {
          err(e);
        }
      },
    }, icon("trash", 18)),
  );

  return h(
    "div",
    { class: "item" + (unread ? " unread" : "") },
    h(
      "div",
      { class: "head" },
      other ? avatar(other, 26) : null,
      h("div", { class: "who" }, (S.box === "sent" ? "To " : "") + (other ? "@" + other.username : "Unknown")),
      h("span", { class: "small" }, timeAgo(s.createdAt)),
    ),
    body,
    h("div", { class: "tools" }, tools),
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
        h("button", { class: "iconbtn", title: "Send something", onclick: () => { S.to = f.id; chrome.storage.local.set({ activeFriend: f.id }); S.sigs.chips = null; setTab("send"); renderChips(); } }, icon("send", 18)),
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
  $("#server-note").textContent = "Connected to " + API_BASE.replace(/^https?:\/\//, "");
  $("#me-save").onclick = async () => {
    $("#me-err").textContent = "";
    try {
      const { user } = await api("/me", { method: "PATCH", body: { username: $("#me-username").value.trim() } });
      S.user = user;
      await chrome.storage.local.set({ user });
      toast("Name updated");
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
