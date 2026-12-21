import { api, API_BASE } from "./api.js";
import { getIce, sendSignal, startSignalLoop } from "./rtc.js";
import { icon, toast, copyImageBlob, saveBlob } from "./ui.js";

const $ = (s) => document.querySelector(s);
const callId = new URLSearchParams(location.search).get("call");
let pc, stopLoop, ended = false, wasConnected = false, callerInfo = null;
const pending = [];

function setStatus(t, ok = false) {
  $("#status").textContent = t;
  $("#live-dot").classList.toggle("ok", ok);
}

function renderViewerControls() {
  const v = $("#video");
  const mute = $("#btn-mute");
  mute.replaceChildren(icon(v.muted ? "volumeOff" : "volume", 18));
  mute.classList.toggle("off", v.muted);
  $("#btn-takeover").replaceChildren(icon("screen", 17), "Share mine");
  $("#copy-frame").replaceChildren(icon("copy", 17));
  $("#save-frame").replaceChildren(icon("download", 17));
  $("#fs").replaceChildren(icon("maximize", 17));
  $("#leave").replaceChildren(icon("phoneOff", 17), "Leave");
}

function notifyCallEndKeepalive() {
  if (!callId || ended) return;
  ended = true;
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

function over(msg) {
  ended = true;
  stopLoop && stopLoop();
  pc && pc.close();
  $("#stage").classList.remove("hidden");
  $("#ask").classList.add("hidden");
  setStatus(msg, false);
  $("#live-dot i").style.display = "none";
  $("#video").classList.add("hidden");
  $("#viewer-bar").replaceChildren();
  const closeBtn = document.createElement("button");
  closeBtn.className = "btn";
  closeBtn.textContent = "Close tab";
  closeBtn.onclick = () => window.close();
  $("#viewer-bar").append(closeBtn);
}

async function init() {
  if (!callId) return ($("#title").textContent = "Nothing to watch");
  try {
    const info = await api("/calls/" + callId);
    callerInfo = info.caller;
    const who = info.caller.name || "@" + info.caller.username;
    if (info.role !== "callee") {
      $("#title").textContent = "This is your own share";
      $("#ask-bar").classList.add("hidden");
      return;
    }
    if (info.status !== "ringing") {
      $("#title").textContent = "This share has ended";
      $("#desc").textContent = who + " is no longer sharing.";
      $("#ask-bar").classList.add("hidden");
      return;
    }
    $("#title").textContent = who + " wants to share their screen";
    $("#desc").textContent = "Only invited friends can watch. You can leave or share yours anytime.";
  } catch (e) {
    $("#title").textContent = "Couldn't open this";
    $("#desc").textContent = e.status === 401 ? "Open the Beam popup and sign in first." : e.message;
    $("#ask-bar").classList.add("hidden");
  }
}

$("#decline").onclick = async () => {
  try {
    await api(`/calls/${callId}`, { method: "POST", body: { action: "decline" } });
  } catch {}
  window.close();
};

$("#accept").onclick = async () => {
  $("#err").textContent = "";
  try {
    await api(`/calls/${callId}`, { method: "POST", body: { action: "accept" } });
  } catch (e) {
    $("#err").textContent = e.message;
    return;
  }
  $("#ask").classList.add("hidden");
  $("#stage").classList.remove("hidden");
  renderViewerControls();

  const iceServers = await getIce();
  pc = new RTCPeerConnection({ iceServers });
  pc.ontrack = (e) => {
    const v = $("#video");
    if (e.streams && e.streams[0]) v.srcObject = e.streams[0];
  };
  pc.onicecandidate = (e) => e.candidate && sendSignal(callId, "ice", e.candidate.toJSON()).catch(() => {});
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      wasConnected = true;
      setStatus("Live", true);
    } else if (pc.connectionState === "failed") {
      api("/calls/" + callId)
        .then((info) => {
          if ((info && info.status === "ended") || wasConnected) over("Sharing ended");
          else over("Connection failed. Networks may be blocking direct connections.");
        })
        .catch(() => over(wasConnected ? "Sharing ended" : "Connection failed. Networks may be blocking direct connections."));
    } else if (pc.connectionState === "disconnected") {
      setStatus("Reconnecting…", false);
    }
  };

  stopLoop = startSignalLoop(callId, {
    onSignal: async (kind, data) => {
      if (kind === "offer") {
        await pc.setRemoteDescription(data);
        while (pending.length) await pc.addIceCandidate(pending.shift()).catch(() => {});
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendSignal(callId, "answer", { type: answer.type, sdp: answer.sdp });
      } else if (kind === "ice") {
        if (pc.remoteDescription) await pc.addIceCandidate(data).catch(() => {});
        else pending.push(data);
      }
    },
    onEnd: () => over("Sharing ended"),
  });
};

$("#btn-mute").onclick = () => {
  const v = $("#video");
  v.muted = !v.muted;
  renderViewerControls();
  toast(v.muted ? "Audio muted" : "Audio unmuted", v.muted ? "" : "ok");
};

$("#btn-takeover").onclick = () => {
  if (!callerInfo) return;
  // Meet/Zoom handoff: opens sharer tab with takeover=<callId> so old presenter stops cleanly
  const target = chrome.runtime.getURL(
    `screen.html?to=${encodeURIComponent(callerInfo.id)}&name=${encodeURIComponent(callerInfo.username || callerInfo.name || "friend")}&takeover=${encodeURIComponent(callId)}`,
  );
  ended = true;
  stopLoop && stopLoop();
  pc && pc.close();
  location.href = target;
};

$("#leave").onclick = async () => {
  if (!ended && callId) {
    ended = true;
    try {
      await api(`/calls/${callId}`, { method: "POST", body: { action: "end" } });
    } catch {}
  }
  window.close();
};
$("#fs").onclick = () => $("#video").requestFullscreen?.();

function frameBlob() {
  const v = $("#video");
  const c = document.createElement("canvas");
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  return new Promise((res) => c.toBlob(res, "image/png"));
}
$("#copy-frame").onclick = async () => {
  await copyImageBlob(await frameBlob());
  toast("Screenshot copied", "ok");
};
$("#save-frame").onclick = async () => saveBlob(await frameBlob(), "beam-screenshot.png");

window.addEventListener("pagehide", notifyCallEndKeepalive);
window.addEventListener("beforeunload", notifyCallEndKeepalive);

init();
