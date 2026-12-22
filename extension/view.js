import { api, API_BASE } from "./api.js";
import { getIce, sendSignal, startSignalLoop } from "./rtc.js";
import { icon, toast, copyImageBlob, saveBlob } from "./ui.js";

const $ = (s) => document.querySelector(s);
const callId = new URLSearchParams(location.search).get("call");
let pc, stopLoop, ended = false, wasConnected = false, callerInfo = null;
let liveSince = 0;
let timerHandle = null;
let slowHintTimer = null;
const pending = [];
// Unified remote stream so adding presenter's mic mid-call NEVER wipes out the video track!
const remoteStream = new MediaStream();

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

function renderViewerControls() {
  const v = $("#video");
  const mute = $("#btn-mute");
  mute.replaceChildren(icon(v.muted ? "volumeOff" : "volume", 18));
  mute.classList.toggle("off", v.muted);
  $("#btn-takeover").replaceChildren(icon("screen", 17), "Share mine");
  const pipBtn = $("#btn-pip");
  if (document.pictureInPictureEnabled) {
    pipBtn.classList.remove("hidden");
    pipBtn.replaceChildren(icon("pip", 18));
    pipBtn.classList.toggle("active-green", document.pictureInPictureElement === v);
  }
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
  clearInterval(timerHandle);
  clearTimeout(slowHintTimer);
  timerHandle = null;
  stopLoop && stopLoop();
  pc && pc.close();
  if (document.pictureInPictureElement) document.exitPictureInPicture?.().catch(() => {});
  document.title = "Sharing ended — Beam";
  $("#stage").classList.remove("hidden");
  $("#ask").classList.add("hidden");
  setStatus(msg, false);
  $("#live-dot i").style.display = "none";
  $("#call-timer").classList.add("hidden");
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
    const info = await api("/calls/" + callId, { retry: true });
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
    $("#desc").textContent = "Only invited friends can watch. You can leave, pop out PiP, or share yours anytime.";
    document.title = `${who}'s screen — Beam`;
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
    await api(`/calls/${callId}`, { method: "POST", body: { action: "accept" }, retry: true });
  } catch (e) {
    $("#err").textContent = e.message;
    return;
  }
  $("#ask").classList.add("hidden");
  $("#stage").classList.remove("hidden");
  renderViewerControls();

  const v = $("#video");
  v.srcObject = remoteStream;

  slowHintTimer = setTimeout(() => {
    if (!wasConnected && !ended) {
      setStatus("Still connecting… restrictive Wi-Fi may delay P2P", false);
    }
  }, 10_000);

  const iceServers = await getIce();
  pc = new RTCPeerConnection({ iceServers });

  pc.ontrack = (e) => {
    // Keep one unified MediaStream so newly added mic/system audio tracks never wipe video
    if (!remoteStream.getTracks().some((t) => t.id === e.track.id)) {
      remoteStream.addTrack(e.track);
    }
    e.track.onended = () => {
      remoteStream.removeTrack(e.track);
    };
    v.play().catch(() => {
      // If unmuted autoplay is blocked, fall back smoothly to muted playback
      if (!v.muted) {
        v.muted = true;
        renderViewerControls();
        v.play().catch(() => {});
        toast("Tap speaker icon to unmute");
      }
    });
  };

  pc.onicecandidate = (e) => e.candidate && sendSignal(callId, "ice", e.candidate.toJSON()).catch(() => {});
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      wasConnected = true;
      clearTimeout(slowHintTimer);
      stopLoop && stopLoop.setConnected(true);
      startTimerIfNeeded();
      const who = callerInfo ? callerInfo.name || "@" + callerInfo.username : "Live";
      setStatus(`Live · ${who}`, true);
    } else if (pc.connectionState === "failed") {
      api("/calls/" + callId)
        .then((info) => {
          if ((info && info.status === "ended") || wasConnected) over("Sharing ended");
          else over("Connection failed. Networks may be blocking direct P2P.");
        })
        .catch(() => over(wasConnected ? "Sharing ended" : "Connection failed. Networks may be blocking direct P2P."));
    } else if (pc.connectionState === "disconnected") {
      stopLoop && stopLoop.setConnected(false);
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

function toggleMute() {
  const v = $("#video");
  v.muted = !v.muted;
  renderViewerControls();
  toast(v.muted ? "Audio muted" : "Audio unmuted", v.muted ? "" : "ok");
}

async function togglePip() {
  const v = $("#video");
  if (!document.pictureInPictureEnabled || !v.videoWidth) return;
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await v.requestPictureInPicture();
    renderViewerControls();
  } catch {
    toast("Couldn't open Picture-in-Picture", "bad");
  }
}

function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else $("#video").requestFullscreen?.();
}

$("#btn-mute").onclick = toggleMute;
$("#btn-pip").onclick = togglePip;
$("#video").addEventListener("enterpictureinpicture", renderViewerControls);
$("#video").addEventListener("leavepictureinpicture", renderViewerControls);
$("#video").ondblclick = toggleFs;

$("#btn-takeover").onclick = () => {
  if (!callerInfo) return;
  const target = chrome.runtime.getURL(
    `screen.html?to=${encodeURIComponent(callerInfo.id)}&name=${encodeURIComponent(callerInfo.username || callerInfo.name || "friend")}&takeover=${encodeURIComponent(callId)}`,
  );
  ended = true;
  clearInterval(timerHandle);
  clearTimeout(slowHintTimer);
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
$("#fs").onclick = toggleFs;

function frameBlob() {
  const v = $("#video");
  if (!v.videoWidth || !v.videoHeight) throw new Error("Wait for video frame first");
  const c = document.createElement("canvas");
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Capture failed"))), "image/png"));
}
$("#copy-frame").onclick = async () => {
  try {
    await copyImageBlob(await frameBlob());
    toast("Screenshot copied", "ok");
  } catch (e) {
    toast(e.message || "Wait for video to load", "bad");
  }
};
$("#save-frame").onclick = async () => {
  try {
    saveBlob(await frameBlob(), "beam-screenshot.png");
    toast("Screenshot saved", "ok");
  } catch (e) {
    toast(e.message || "Wait for video to load", "bad");
  }
};

document.addEventListener("keydown", (e) => {
  if (ended || !pc || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
  const k = e.key.toLowerCase();
  if (k === "m") toggleMute();
  else if (k === "f") toggleFs();
  else if (k === "p") togglePip();
});

window.addEventListener("pagehide", notifyCallEndKeepalive);
window.addEventListener("beforeunload", notifyCallEndKeepalive);

init();
