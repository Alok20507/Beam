import { api, API_BASE } from "./api.js";
import { getIce, sendSignal, startSignalLoop } from "./rtc.js";
import { h, icon, avatar, toast } from "./ui.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const initialTo = params.get("to");
const initialName = params.get("name") || "your friend";
const takeoverCallId = params.get("takeover") || "";
$("#who").textContent = "@" + initialName;

let stream = null;
let micStream = null;
let micEnabled = false;
let videoPaused = false;
let finished = false;
let inviteOpen = false;
const peers = new Map(); // callId -> { pc, stopLoop, ringTimer, userId, name, connected, wasConnected }
const invitedIds = new Set();

function setStatus(t, ok = false) {
  $("#status").textContent = t;
  $("#live-dot").classList.toggle("ok", ok);
}

function updateViewerCount() {
  let active = 0;
  for (const p of peers.values()) if (p.connected) active++;
  const pill = $("#viewer-count");
  pill.textContent = `${active} watching`;
  pill.classList.toggle("hidden", active === 0);
  pill.classList.toggle("ok", active > 0);
  if (active > 0) setStatus(`Live — sharing with ${active} ${active === 1 ? "friend" : "friends"}`, true);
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
  p.stopLoop && p.stopLoop();
  p.pc && p.pc.close();
  if (notifyServer) notifyEndKeepalive(callId);
  updateViewerCount();
}

function finish(msg, notifyServer = true, takeoverInfo = null) {
  if (finished) return;
  finished = true;
  for (const cid of Array.from(peers.keys())) dropPeer(cid, notifyServer);
  stream && stream.getTracks().forEach((t) => t.stop());
  micStream && micStream.getTracks().forEach((t) => t.stop());
  document.title = "Sharing ended";
  setStatus(msg, false);
  $("#preview").classList.add("hidden");
  $("#invite-panel").classList.add("hidden");
  $("#viewer-count").classList.add("hidden");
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

async function addPeer(toUserId, peerName, opts = {}) {
  const created = await api("/calls", {
    method: "POST",
    body: {
      toUserId,
      keepExisting: Boolean(opts.keepExisting),
      ...(opts.takeoverCallId ? { takeoverCallId: opts.takeoverCallId } : {}),
    },
  });
  const callId = created.id;
  invitedIds.add(toUserId);

  const iceServers = await getIce();
  const pc = new RTCPeerConnection({ iceServers });
  const pending = [];

  for (const t of stream.getTracks()) pc.addTrack(t, stream);
  if (micStream) {
    for (const t of micStream.getAudioTracks()) pc.addTrack(t, micStream);
  }

  const entry = { pc, stopLoop: null, ringTimer: null, userId: toUserId, name: peerName, connected: false, wasConnected: false };
  peers.set(callId, entry);

  pc.onicecandidate = (e) => e.candidate && sendSignal(callId, "ice", e.candidate.toJSON()).catch(() => {});
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      entry.connected = true;
      entry.wasConnected = true;
      clearTimeout(entry.ringTimer);
      updateViewerCount();
    } else if (pc.connectionState === "failed") {
      entry.connected = false;
      api(`/calls/${callId}`)
        .then((info) => {
          const endedByViewer = info && (info.status === "ended" || info.status === "declined");
          dropPeer(callId, !endedByViewer);
          if (peers.size === 0 && !finished) {
            finish(
              endedByViewer || entry.wasConnected
                ? `${peerName} stopped watching`
                : "Connection failed. Networks may be blocking direct connections.",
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
    } else if (pc.connectionState === "disconnected") {
      entry.connected = false;
      updateViewerCount();
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await sendSignal(callId, "offer", { type: offer.type, sdp: offer.sdp });

  entry.stopLoop = startSignalLoop(callId, {
    onSignal: async (kind, data) => {
      if (kind === "answer") {
        await pc.setRemoteDescription(data);
        while (pending.length) await pc.addIceCandidate(pending.shift()).catch(() => {});
      } else if (kind === "ice") {
        if (pc.remoteDescription) await pc.addIceCandidate(data).catch(() => {});
        else pending.push(data);
      } else if (kind === "takeover") {
        // Another participant started sharing — stop ours cleanly and offer Watch button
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
  mic.replaceChildren(icon(micEnabled ? "mic" : "micOff", 18));
  mic.classList.toggle("off", !micEnabled && Boolean(micStream));
  mic.classList.toggle("active-green", micEnabled);

  const pause = $("#btn-pause");
  pause.replaceChildren(icon(videoPaused ? "play" : "pause", 18));
  pause.classList.toggle("off", videoPaused);

  $("#btn-switch").replaceChildren(icon("swap", 18));
  $("#btn-invite").replaceChildren(icon("userPlus", 18));
  $("#btn-fs").replaceChildren(icon("maximize", 18));
  $("#stop").replaceChildren(icon("phoneOff", 17), "End");
  $("#invite-close").replaceChildren(icon("x", 15));
}

async function toggleMic() {
  if (!micStream) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micEnabled = true;
      const track = micStream.getAudioTracks()[0];
      for (const p of peers.values()) {
        p.pc.addTrack(track, micStream);
        // Renegotiate cleanly so viewers hear mic right away
        const offer = await p.pc.createOffer();
        await p.pc.setLocalDescription(offer);
        const cid = [...peers.entries()].find(([, v]) => v === p)?.[0];
        if (cid) await sendSignal(cid, "offer", { type: offer.type, sdp: offer.sdp });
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
  try {
    const next = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    const newVideo = next.getVideoTracks()[0];
    if (!newVideo) return;
    newVideo.contentHint = "detail";
    newVideo.enabled = !videoPaused;
    newVideo.onended = () => finish("Sharing stopped");

    const oldVideo = stream.getVideoTracks()[0];
    for (const p of peers.values()) {
      const sender = p.pc.getSenders().find((s) => s.track && s.track.kind === "video");
      if (sender) await sender.replaceTrack(newVideo).catch(() => {});
    }
    if (oldVideo) oldVideo.stop();
    stream = next;
    $("#preview").srcObject = stream;
    toast("Screen switched", "ok");
  } catch {
    // user cancelled
  }
}

async function openInvitePanel() {
  inviteOpen = !inviteOpen;
  $("#invite-panel").classList.toggle("hidden", !inviteOpen);
  if (!inviteOpen) return;
  const listEl = $("#invite-list");
  listEl.replaceChildren(h("div", { class: "small", style: "padding:6px" }, "Loading friends…"));
  try {
    const { friends } = await api("/friends");
    listEl.replaceChildren();
    const available = friends.filter((f) => !invitedIds.has(f.id));
    if (!available.length) {
      listEl.append(h("div", { class: "small", style: "padding:6px" }, "All your friends are already invited."));
      return;
    }
    for (const f of available) {
      const btn = h(
        "button",
        {
          class: "btn sm",
          onclick: async () => {
            btn.disabled = true;
            btn.textContent = "Invited";
            try {
              await addPeer(f.id, f.name || f.username, { keepExisting: true });
              toast(`Invited @${f.username}`, "ok");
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
        h("div", { class: "invite-row" }, avatar(f, 30, true), h("div", { class: "grow" }, f.name || "@" + f.username), btn),
      );
    }
  } catch (e) {
    listEl.replaceChildren(h("div", { class: "err" }, e.message || "Failed to load friends"));
  }
}

$("#start").onclick = async () => {
  $("#err").textContent = "";
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
  } catch {
    $("#err").textContent = "Sharing was cancelled.";
    return;
  }
  try {
    $("#start-card").classList.add("hidden");
    $("#live-card").classList.remove("hidden");
    $("#preview").srcObject = stream;
    const vt = stream.getVideoTracks()[0];
    if (vt) {
      vt.contentHint = "detail";
      vt.onended = () => finish("Sharing stopped");
    }
    renderButtons();
    await addPeer(initialTo, initialName, { takeoverCallId });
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
$("#btn-fs").onclick = () => $("#preview").requestFullscreen?.();
$("#stop").onclick = () => finish("You stopped sharing");

window.addEventListener("pagehide", () => {
  if (!finished) for (const cid of Array.from(peers.keys())) notifyEndKeepalive(cid);
});
window.addEventListener("beforeunload", () => {
  if (!finished) for (const cid of Array.from(peers.keys())) notifyEndKeepalive(cid);
});
