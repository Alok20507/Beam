import { API_BASE, GOOGLE, WEB_CLIENT_ID } from "./config.js";

export { API_BASE, GOOGLE, WEB_CLIENT_ID };

export function formatBadge(n) {
  if (!n || n <= 0) return "";
  return n > 3 ? "3+" : String(n);
}

export function compareVersions(a, b) {
  const pa = String(a || "0").split(".").map((x) => parseInt(x, 10) || 0);
  const pb = String(b || "0").split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

export async function checkForUpdate() {
  try {
    const res = await fetch(API_BASE + "/api/version", { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    const current = chrome.runtime.getManifest().version;
    const hasUpdate = Boolean(data.version && compareVersions(data.version, current) > 0);
    const info = hasUpdate ? { ...data, current } : null;
    await chrome.storage.local.set({ updateAvailable: info, lastUpdateCheck: Date.now() });
    return info;
  } catch {
    return null;
  }
}

export async function setExtensionBadge(n) {
  const text = formatBadge(n);
  chrome.action.setBadgeBackgroundColor({ color: "#ff3b30" });
  chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
  chrome.action.setBadgeText({ text });
}

let lastWakePing = 0;
let wakePromise = null;

/** Lightweight fire-and-forget wake ping for serverless + Neon scale-to-zero. */
export function wakeServer(force = false) {
  const now = Date.now();
  if (!force && now - lastWakePing < 12_000) return wakePromise || Promise.resolve(true);
  lastWakePing = now;
  wakePromise = fetch(API_BASE + "/api/health", { cache: "no-store", priority: "high" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      wakePromise = null;
    });
  return wakePromise;
}

export async function api(path, opts = {}) {
  const { method = "GET", body, form, raw, retry = false } = opts;
  const { token } = await chrome.storage.local.get("token");
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  let res;
  const maxAttempts = retry ? 2 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      res = await fetch(API_BASE + "/api" + path, { method, headers, body: payload });
      if (attempt < maxAttempts - 1 && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((r) => setTimeout(r, 650));
        continue;
      }
      break;
    } catch {
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 650));
        continue;
      }
      const e = new Error("Can't reach the Beam server");
      e.status = 0;
      throw e;
    }
  }
  if (raw && res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    await chrome.storage.local.remove(["token", "user"]);
  }
  if (!res.ok) {
    const e = new Error(data.error || "Something went wrong");
    e.status = res.status;
    throw e;
  }
  return data;
}

export async function signIn(manualEmail, opts = {}) {
  let body;
  if (GOOGLE) {
    if (opts.switchAccount) {
      try {
        const old = await chrome.identity.getAuthToken({ interactive: false });
        const oldToken = typeof old === "string" ? old : old && old.token;
        if (oldToken) await chrome.identity.removeCachedAuthToken({ token: oldToken });
        if (chrome.identity.clearAllCachedAuthTokens) {
          await new Promise((resolve) => chrome.identity.clearAllCachedAuthTokens(resolve));
        }
      } catch {}
    }
    let accessToken;
    try {
      const r = await chrome.identity.getAuthToken({ interactive: true });
      accessToken = typeof r === "string" ? r : r && r.token;
    } catch (e) {
      // If Vercel GOOGLE_CLIENT_ID is misconfigured as a Web client ID, seamlessly
      // fall back to launchWebAuthFlow instead of showing a raw "bad client id" error.
      if (WEB_CLIENT_ID && /bad client id/i.test(String(e && e.message))) {
        return signInOtherGoogleAccount();
      }
      throw e;
    }
    if (!accessToken) throw new Error("Google sign-in was cancelled");
    body = { accessToken };
  } else {
    let email = "";
    try {
      const info = await chrome.identity.getProfileUserInfo({ accountStatus: "ANY" });
      email = info.email || "";
    } catch {}
    email = email || (manualEmail || "").trim();
    if (!email) {
      const e = new Error("Enter your Google email to continue");
      e.code = "NEED_EMAIL";
      throw e;
    }
    body = { email };
  }
  await chrome.storage.local.remove("token");
  const res = await api("/auth/login", { method: "POST", body });
  await chrome.storage.local.set({
    token: res.token,
    user: res.user,
    lastUser: { name: res.user.name, username: res.user.username, email: res.user.email },
    cursor: -1,
    reqCount: -1,
    prevUnread: -1,
  });
  chrome.runtime.sendMessage({ type: "wake" }).catch(() => {});
  return res.user;
}

export async function uploadFileDirect(toUserId, file, text) {
  const sig = await api("/shares/sign", {
    method: "POST",
    body: { toUserId, size: file.size },
  });
  if (!sig.direct) {
    const fd = new FormData();
    fd.set("toUserId", toUserId);
    if (text) fd.set("text", text);
    fd.set("file", file, file.name);
    return api("/shares", { method: "POST", form: fd });
  }
  const fd = new FormData();
  fd.append("file", file, file.name || "file");
  fd.append("api_key", sig.apiKey);
  fd.append("timestamp", sig.timestamp);
  fd.append("folder", sig.folder);
  fd.append("signature", sig.signature);

  const up = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/auto/upload`, {
    method: "POST",
    body: fd,
  });
  if (!up.ok) {
    const errData = await up.json().catch(() => ({}));
    throw new Error((errData.error && errData.error.message) || "Upload failed");
  }
  const data = await up.json();
  return api("/shares", {
    method: "POST",
    body: {
      toUserId,
      text: text || "",
      cloudinary: {
        publicId: data.public_id,
        resourceType: data.resource_type,
        secureUrl: data.secure_url,
        fileName: file.name || "file",
        mimeType: file.type || "application/octet-stream",
        size: file.size,
      },
    },
  });
}

export async function signInOtherGoogleAccount() {
  if (!WEB_CLIENT_ID) {
    throw new Error("Multi-account login needs GOOGLE_WEB_CLIENT_ID configured on the server");
  }
  const redirectUrl = chrome.identity.getRedirectURL();
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const authUrl =
    "https://accounts.google.com/o/oauth2/v2/auth?" +
    new URLSearchParams({
      client_id: WEB_CLIENT_ID,
      redirect_uri: redirectUrl,
      response_type: "token",
      scope: "openid email profile",
      prompt: "select_account",
      state,
    }).toString();

  const responseUrl = await chrome.identity.launchWebAuthFlow({
    url: authUrl,
    interactive: true,
  });
  if (!responseUrl) throw new Error("Google sign-in was cancelled");
  const hash = new URL(responseUrl).hash.slice(1);
  const params = new URLSearchParams(hash);
  if (params.get("state") !== state) throw new Error("Sign-in security check failed");
  const accessToken = params.get("access_token");
  if (!accessToken) throw new Error("Google sign-in was cancelled");

  await chrome.storage.local.remove("token");
  const res = await api("/auth/login", { method: "POST", body: { accessToken } });
  await chrome.storage.local.set({
    token: res.token,
    user: res.user,
    lastUser: { name: res.user.name, username: res.user.username, email: res.user.email },
    cursor: -1,
    reqCount: -1,
    prevUnread: -1,
  });
  chrome.runtime.sendMessage({ type: "wake" }).catch(() => {});
  return res.user;
}

export async function signOut() {
  try {
    await api("/me", { method: "DELETE" });
  } catch {}
  if (GOOGLE) {
    try {
      const r = await chrome.identity.getAuthToken({ interactive: false });
      const t = typeof r === "string" ? r : r && r.token;
      if (t) await chrome.identity.removeCachedAuthToken({ token: t });
      if (chrome.identity.clearAllCachedAuthTokens) {
        await new Promise((resolve) => chrome.identity.clearAllCachedAuthTokens(resolve));
      }
    } catch {}
  }
  await chrome.storage.local.remove([
    "token",
    "user",
    "cursor",
    "reqCount",
    "prevUnread",
    "activeFriend",
    "cachedFriends",
    "cachedInbox",
    "cachedSent",
    "cachedIncoming",
    "cachedOutgoing",
  ]);
  setExtensionBadge(0);
}
