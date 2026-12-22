import { api, API_BASE } from "./api.js";
import { getIce, sendSignal, startSignalLoop } from "./rtc.js";
import { h, icon, avatar, toast } from "./ui.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const initialTo = params.get("to");
const initialName = params.get("name") || "your friend";
const takeoverCallId = params.get("takeover") || "";
$("#who").textContent = "@" + initialName;

const QUALITY_PRESETS = {
  text: { width: 1920, height: 1080, frameRate: 15, hint: "detail", degradation: "maintain-resolution" },
  balanced: { width: 1920, height: 1080, frameRate: 30, hint: "detail", degradation: "balanced" },
  smooth: { width: 1280, height: 720, frameRate: 60, hint: "motion", degradation: "maintain-framerate" },
};

let selectedQuality = "balanced";
let stream = null;
let micStream = null;
let micEnabled = false;
let videoPaused = false;
let finished = false;
let inviteOpen = false;
let liveSince = 0;
let timerHandle = null;
const peers = new Map(); // callId -> { pc, stopLoop, ringTimer, reconnectTimer, userId, name, status, connected, wasConnected }
const invitedIds = new Set();

for (const btn of document.querySelectorAll("#quality-seg button")) {
  btn.onclick = () => {
    selectedQuality = btn.dataset.q || "balanced";
    for (const b of document.querySelectorAll("#quality-seg button")) b.classList.toggle("on", b === btn);
  };
}

function fmtDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const hrs = Math.floor(m / 60);
  const sec = String(s % 60).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${String(m % 60).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
}

function startTimerIfNeeded() {
  if (timerHandle) return;
  liveSince = Date.now();
  const el = $("#call-timer");
  el.classList.remove("hidden");
  el.textContent = "00:00";
  timerHandle = setInterval(() => {
    el.textContent = fmtDuration(Date.now() - liveSince);
  }, 1000);
}

function setStatus(t, ok = false) {
  $("#status").textContent = t;
  $("#live-dot").classList.toggle("ok", ok);
}

function updateViewerCount() {
  let active = 0;
  let ringing = 0;
  for (const p of peers.values()) {
    if (p.connected) active++;
    else ringing++;
  }
  const pill = $("#viewer-count");
  pill.textContent = `${active} watching`;
  pill.classList.toggle("hidden", active === 0);
  pill.classList.toggle("ok", active > 0);
  if (active > 0) {
    startTimerIfNeeded();
    setStatus(`Live — sharing with ${active} ${active === 1 ? "friend" : "friends"}`, true);
  } else if (ringing > 0 && !finished) {
    const first = [...peers.values()][0];
    setStatus(first.status === "active" ? `Connecting to ${first.name}…` : `Ringing ${first.name}…`, false);
  }
  if (inviteOpen) refreshInviteList();
}

function notifyEndKeepalive(callId) {
  chrome.storage.local.get("token").then(({ token }) => {
    if (!token) return;
    fetch(`${API_BASE}/api/calls/${callId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ action: "end" }),
      keepalive: true,
    }).catch(() => {});
  });
}

function dropPeer(callId, notifyServer = true) {
  const p = peers.get(callId);
  if (!p) return;
  peers.delete(callId);
  clearTimeout(p.ringTimer);
  clearTimeout(p.reconnectTimer);
  p.stopLoop && p.stopLoop();
  p.pc && p.pc.close();
  if (notifyServer) notifyEndKeepalive(callId);
  updateViewerCount();
}

function finish(msg, notifyServer = true, takeoverInfo = null) {
  if (finished) return;
  finished = true;
  clearInterval(timerHandle);
  timerHandle = null;
  for (const cid of Array.from(peers.keys())) dropPeer(cid, notifyServer);
  stream && stream.getTracks().forEach((t) => t.stop());
  micStream && micStream.getTracks().forEach((t) => t.stop());
  document.title = "Sharing ended — Beam";
  setStatus(msg, false);
  $("#preview").classList.add("hidden");
  $("#invite-panel").classList.add("hidden");
  $("#viewer-count").classList.add("hidden");
  $("#call-timer").classList.add("hidden");
  $("#host-bar").replaceChildren(
    h("button", { class: "btn", onclick: () => window.close() }, "Close tab"),
  );
  if (takeoverInfo && takeoverInfo.newCallId) {
    const slot = $("#takeover-slot");
    slot.classList.remove("hidden");
    slot.replaceChildren(
      h(
        "button",
        {
          class: "btn ok",
          onclick: () => (location.href = chrome.runtime.getURL(`view.html?call=${takeoverInfo.newCallId}`)),
        },
        `Watch ${takeoverInfo.byName}'s screen`,
      ),
    );
  }
}

function applyPresetToTrack(videoTrack, pc) {
  const preset = QUALITY_PRESETS[selectedQuality] || QUALITY_PRESETS.balanced;
  if (videoTrack) {
    try {
      videoTrack.contentHint = preset.hint;
    } catch {}
  }
  if (pc) {
    for (const sender of pc.getSenders()) {
      if (sender.track && sender.track.kind === "video") {
        try {
          const p = sender.getParameters();
          p.degradationPreference = preset.degradation;
          sender.setParameters(p).catch(() => {});
        } catch {}
      }
    }
  }
}

async function captureDisplay() {
  const preset = QUALITY_PRESETS[selectedQuality] || QUALITY_PRESETS.balanced;
  const s = await navigator.mediaDevices.getDisplayMedia({
    video: {
      width: { ideal: preset.width },
      height: { ideal: preset.height },
      frameRate: { ideal: preset.frameRate, max: preset.frameRate },
    },
    audio: true,
  });
  const vt = s.getVideoTracks()[0];
  if (vt) {
    try {
      vt.contentHint = preset.hint;
    } catch {}
  }
  return s;
}

async function renegotiate(callId, entry) {
  if (!entry || !entry.pc || finished) return;
  if (entry.pc.signalingState !== "stable") return;
  try {
    const offer = await entry.pc.createOffer();
    await entry.pc.setLocalDescription(offer);
    await sendSignal(callId, "offer", { type: offer.type, sdp: offer.sdp });
  } catch {}
}

async function addPeer(toUserId, peerName, opts = {}) {
  const created = await api("/calls", {
    method: "POST",
    body: {
      toUserId,
      keepExisting: Boolean(opts.keepExisting),
      ...(opts.takeoverCallId ? { takeoverCallId: opts.takeoverCallId } : {}),
    },
    retry: true,
  });
  const callId = created.id;
  invitedIds.add(toUserId);

  const iceServers = await getIce();
  const pc = new RTCPeerConnection({ iceServers });
  const pending = [];

  for (const t of stream.getTracks()) pc.addTrack(t, stream);
  if (micStream) {
    for (const t of micStream.getAudioTracks()) {
      t.enabled = micEnabled;
      pc.addTrack(t, micStream);
    }
  }
  applyPresetToTrack(stream.getVideoTracks()[0], pc);

  const entry = {
    pc,
    stopLoop: null,
    ringTimer: null,
    reconnectTimer: null,
    userId: toUserId,
    name: peerName,
    status: "ringing",
    connected: false,
    wasConnected: false,
  };
  peers.set(callId, entry);

  pc.onicecandidate = (e) => e.candidate && sendSignal(callId, "ice", e.candidate.toJSON()).catch(() => {});
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      entry.connected = true;
      entry.wasConnected = true;
      clearTimeout(entry.ringTimer);
      clearTimeout(entry.reconnectTimer);
      entry.stopLoop && entry.stopLoop.setConnected(true);
      updateViewerCount();
    } else if (pc.connectionState === "disconnected") {
      entry.connected = false;
      entry.stopLoop && entry.stopLoop.setConnected(false);
      updateViewerCount();
      // Give brief Wi-Fi drops 4s to recover via ICE restart before tearing down
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = setTimeout(async () => {
        if (finished || !peers.has(callId) || pc.connectionState === "connected") return;
        try {
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          await sendSignal(callId, "offer", { type: offer.type, sdp: offer.sdp });
        } catch {}
      }, 4000);
    } else if (pc.connectionState === "failed") {
      entry.connected = false;
      clearTimeout(entry.reconnectTimer);
      api(`/calls/${callId}`)
        .then((info) => {
          const endedByViewer = info && (info.status === "ended" || info.status === "declined");
          dropPeer(callId, !endedByViewer);
          if (peers.size === 0 && !finished) {
            finish(
              endedByViewer || entry.wasConnected
                ? `${peerName} stopped watching`
                : "Connection failed. Networks may be blocking direct P2P.",
              false,
            );
          }
        })
        .catch(() => {
          dropPeer(callId, false);
          if (peers.size === 0 && !finished) {
            finish(entry.wasConnected ? `${peerName} stopped watching` : "Connection failed.", false);
          }
        });
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await sendSignal(callId, "offer", { type: offer.type, sdp: offer.sdp });

  entry.stopLoop = startSignalLoop(callId, {
    onStatus: (st) => {
      entry.status = st;
      if (st === "active" && !entry.connected) updateViewerCount();
    },
    onSignal: async (kind, data) => {
      if (kind === "answer") {
        if (pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(data);
          while (pending.length) await pc.addIceCandidate(pending.shift()).catch(() => {});
        }
      } else if (kind === "ice") {
        if (pc.remoteDescription) await pc.addIceCandidate(data).catch(() => {});
        else pending.push(data);
      } else if (kind === "takeover") {
        finish(`${data.byName} started sharing their screen`, false, data);
      }
    },
    onEnd: (s) => {
      if (finished) return;
      dropPeer(callId, false);
      toast(s === "declined" ? `${peerName} declined` : `${peerName} left`);
      if (peers.size === 0) finish(s === "declined" ? `${peerName} declined` : `${peerName} stopped watching`, false);
    },
  });

  entry.ringTimer = setTimeout(() => {
    if (!entry.connected && !finished) {
      dropPeer(callId, true);
      if (peers.size === 0) finish("No answer", false);
    }
  }, 60_000);
}

function renderButtons() {
  const mic = $("#btn-mic");
  mic.replaceChildren(icon(micEnabled ? "mic" : "micOff", 18), micEnabled ? "Mic on" : "Mic");
  mic.classList.toggle("off", !micEnabled && Boolean(micStream));
  mic.classList.toggle("active-green", micEnabled);

  const pause = $("#btn-pause");
  pause.replaceChildren(icon(videoPaused ? "play" : "pause", 18), videoPaused ? "Resume" : "Pause");
  pause.classList.toggle("off", videoPaused);

  $("#btn-switch").replaceChildren(icon("swap", 18), "Switch");
  $("#btn-invite").replaceChildren(icon("userPlus", 18), "Invite");
  $("#btn-fs").replaceChildren(icon("maximize", 18));
  $("#stop").replaceChildren(icon("phoneOff", 17), "End");
  $("#invite-close").replaceChildren(icon("x", 15));
}

async function toggleMic() {
  if (!micStream) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micEnabled = true;
      const track = micStream.getAudioTracks()[0];
      for (const [cid, p] of peers.entries()) {
        p.pc.addTrack(track, micStream);
        await renegotiate(cid, p);
      }
      toast("Mic on", "ok");
    } catch {
      toast("Mic permission denied", "bad");
      return;
    }
  } else {
    micEnabled = !micEnabled;
    micStream.getAudioTracks().forEach((t) => (t.enabled = micEnabled));
    toast(micEnabled ? "Mic on" : "Mic muted", micEnabled ? "ok" : "");
  }
  renderButtons();
}

function togglePause() {
  if (!stream) return;
  videoPaused = !videoPaused;
  stream.getVideoTracks().forEach((t) => (t.enabled = !videoPaused));
  toast(videoPaused ? "Screen paused" : "Screen resumed", videoPaused ? "" : "ok");
  renderButtons();
}

async function switchScreen() {
  let next;
  try {
    next = await captureDisplay();
  } catch {
    return; // user cancelled
  }
  const newVideo = next.getVideoTracks()[0];
  if (!newVideo) {
    next.getTracks().forEach((t) => t.stop());
    return;
  }
  newVideo.enabled = !videoPaused;
  newVideo.onended = () => finish("Sharing stopped");

  const newSysAudio = next.getAudioTracks()[0] || null;
  const oldStream = stream;
  const oldSysAudioId = oldStream.getAudioTracks()[0]?.id || null;

  for (const [cid, p] of peers.entries()) {
    const vSender = p.pc.getSenders().find((s) => s.track && s.track.kind === "video");
    if (vSender) await vSender.replaceTrack(newVideo).catch(() => {});
    applyPresetToTrack(newVideo, p.pc);

    // Replace or attach/remove system/tab audio cleanly without touching mic track
    const micTrackId = micStream?.getAudioTracks()[0]?.id || null;
    const sysAudioSender = p.pc
      .getSenders()
      .find((s) => s.track && s.track.kind === "audio" && s.track.id !== micTrackId && (oldSysAudioId ? s.track.id === oldSysAudioId : true));

    if (newSysAudio && sysAudioSender) {
      await sysAudioSender.replaceTrack(newSysAudio).catch(() => {});
    } else if (newSysAudio && !sysAudioSender) {
      p.pc.addTrack(newSysAudio, next);
      await renegotiate(cid, p);
    } else if (!newSysAudio && sysAudioSender) {
      await sysAudioSender.replaceTrack(null).catch(() => {});
    }
  }

  // Properly release ALL old capture tracks (video AND old tab/system audio!)
  oldStream.getTracks().forEach((t) => t.stop());
  stream = next;
  $("#preview").srcObject = stream;
  toast("Screen switched", "ok");
}

let cachedInviteFriends = null;
async function refreshInviteList() {
  const listEl = $("#invite-list");
  if (!listEl) return;
  try {
    if (!cachedInviteFriends) {
      listEl.replaceChildren(h("div", { class: "small", style: "padding:6px" }, "Loading friends…"));
      cachedInviteFriends = (await api("/friends", { retry: true })).friends;
    }
    listEl.replaceChildren();

    // Active / ringing participants
    for (const p of peers.values()) {
      listEl.append(
        h(
          "div",
          { class: "invite-row" },
          h("span", { class: "avatar", style: "width:28px;height:28px;font-size:11px" }, (p.name || "?").slice(0, 2).toUpperCase()),
          h("div", { class: "grow" }, p.name),
          h("span", { class: "status-pill" + (p.connected ? " ok" : "") }, p.connected ? "Watching" : "Ringing…"),
        ),
      );
    }

    const available = cachedInviteFriends.filter((f) => !invitedIds.has(f.id));
    if (!available.length && peers.size === 0) {
      listEl.append(h("div", { class: "small", style: "padding:6px" }, "No friends available to invite."));
      return;
    }
    for (const f of available) {
      const btn = h(
        "button",
        {
          class: "btn sm",
          onclick: async () => {
            btn.disabled = true;
            btn.textContent = "Inviting…";
            try {
              await addPeer(f.id, f.name || f.username, { keepExisting: true });
              toast(`Invited @${f.username}`, "ok");
              refreshInviteList();
            } catch (e) {
              btn.disabled = false;
              btn.textContent = "Invite";
              toast(e.message || "Couldn't invite", "bad");
            }
          },
        },
        "Invite",
      );
      listEl.append(
        h("div", { class: "invite-row" }, avatar(f, 28, true), h("div", { class: "grow" }, f.name || "@" + f.username), btn),
      );
    }
  } catch (e) {
    listEl.replaceChildren(h("div", { class: "err" }, e.message || "Failed to load friends"));
  }
}

async function openInvitePanel() {
  inviteOpen = !inviteOpen;
  $("#invite-panel").classList.toggle("hidden", !inviteOpen);
  if (!inviteOpen) return;
  cachedInviteFriends = null;
  await refreshInviteList();
}

$("#cancel-start").onclick = () => window.close();

$("#start").onclick = async () => {
  $("#err").textContent = "";
  if (!initialTo) {
    $("#err").textContent = "Open Beam and choose a friend to share with.";
    return;
  }
  try {
    stream = await captureDisplay();
  } catch {
    $("#err").textContent = "Sharing was cancelled.";
    return;
  }
  try {
    $("#start-card").classList.add("hidden");
    $("#live-card").classList.remove("hidden");
    $("#preview").srcObject = stream;
    const vt = stream.getVideoTracks()[0];
    if (vt) vt.onended = () => finish("Sharing stopped");
    renderButtons();
    await addPeer(initialTo, initialName, { takeoverCallId });
    document.title = `Sharing with @${initialName} — Beam`;
    setStatus(`Ringing ${initialName}…`, false);
  } catch (e) {
    finish(e.message || "Something went wrong");
  }
};

$("#btn-mic").onclick = toggleMic;
$("#btn-pause").onclick = togglePause;
$("#btn-switch").onclick = switchScreen;
$("#btn-invite").onclick = openInvitePanel;
$("#invite-close").onclick = () => {
  inviteOpen = false;
  $("#invite-panel").classList.add("hidden");
};
$("#btn-fs").onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else $("#preview").requestFullscreen?.();
};
$("#preview").ondblclick = () => $("#btn-fs").click();
$("#stop").onclick = () => finish("You stopped sharing");

document.addEventListener("keydown", (e) => {
  if (finished || !stream || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
  const k = e.key.toLowerCase();
  if (k === "m") toggleMic();
  else if (k === "p") togglePause();
  else if (k === "f") $("#btn-fs").click();
});

window.addEventListener("pagehide", () => {
  if (!finished) for (const cid of Array.from(peers.keys())) notifyEndKeepalive(cid);
});
window.addEventListener("beforeunload", () => {
  if (!finished) for (const cid of Array.from(peers.keys())) notifyEndKeepalive(cid);
});
