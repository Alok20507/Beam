import { API_BASE, GOOGLE } from "./config.js";

export { API_BASE, GOOGLE };

export async function api(path, opts = {}) {
  const { method = "GET", body, form, raw } = opts;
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
  try {
    res = await fetch(API_BASE + "/api" + path, { method, headers, body: payload });
  } catch {
    const e = new Error("Can't reach the Beam server");
    e.status = 0;
    throw e;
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

export async function signIn(manualEmail) {
  let body;
  if (GOOGLE) {
    const r = await chrome.identity.getAuthToken({ interactive: true });
    const accessToken = typeof r === "string" ? r : r && r.token;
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
  await chrome.storage.local.set({ token: res.token, user: res.user, cursor: -1, reqCount: -1 });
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
  await chrome.storage.local.remove(["token", "user", "cursor", "reqCount", "activeFriend"]);
  chrome.action.setBadgeText({ text: "" });
}
