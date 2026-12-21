import { api } from "./api.js";
import { getIce, sendSignal, startSignalLoop } from "./rtc.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const to = params.get("to");
const name = params.get("name") || "your friend";
$("#who").textContent = "@" + name;

let stream, pc, callId, stopLoop, ringTimer, finished = false, wasConnected = false;
const pending = [];

function notifyCallEndKeepalive() {
  if (!callId) return;
  chrome.storage.local.get("token").then(({ token }) => {
    if (!token) return;
    import("./api.js").then(({ API_BASE }) => {
      fetch(`${API_BASE}/api/calls/${callId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action: "end" }),
        keepalive: true,
      }).catch(() => {});
    });
  });
}

function status(t) {
  $("#status").textContent = t;
}

async function finish(msg, notifyServer = true) {
  if (finished) return;
  finished = true;
  clearTimeout(ringTimer);
  stopLoop && stopLoop();
  stream && stream.getTracks().forEach((t) => t.stop());
  pc && pc.close();
  if (notifyServer && callId) api(`/calls/${callId}`, { method: "POST", body: { action: "end" } }).catch(() => {});
  document.title = "Sharing ended";
  status(msg);
  $("#preview").classList.add("hidden");
  $("#stop").textContent = "Close tab";
  $("#stop").onclick = () => window.close();
  $("#stop").style.cssText = "";
  $("#stop").className = "btn";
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

    const created = await api("/calls", { method: "POST", body: { toUserId: to } });
    callId = created.id;
    const iceServers = await getIce();
    pc = new RTCPeerConnection({ iceServers });
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && sendSignal(callId, "ice", e.candidate.toJSON()).catch(() => {});
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        wasConnected = true;
        clearTimeout(ringTimer);
        status("Live — " + name + " can see your screen");
      } else if (pc.connectionState === "failed") {
        // Check if the viewer simply closed/ended watching before showing a network error
        api(`/calls/${callId}`)
          .then((info) => {
            if (info && (info.status === "ended" || info.status === "declined")) {
              finish(info.status === "declined" ? name + " declined" : name + " stopped watching", false);
            } else if (wasConnected) {
              finish(name + " disconnected", true);
            } else {
              finish("Connection failed. Networks may be blocking direct connections.");
            }
          })
          .catch(() => {
            finish(wasConnected ? name + " stopped watching" : "Connection failed. Networks may be blocking direct connections.");
          });
      } else if (pc.connectionState === "disconnected") {
        status(wasConnected ? "Waiting for " + name + "…" : "Reconnecting…");
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendSignal(callId, "offer", { type: offer.type, sdp: offer.sdp });

    stopLoop = startSignalLoop(callId, {
      onSignal: async (kind, data) => {
        if (kind === "answer") {
          status("Connecting…");
          await pc.setRemoteDescription(data);
          while (pending.length) await pc.addIceCandidate(pending.shift()).catch(() => {});
        } else if (kind === "ice") {
          if (pc.remoteDescription) await pc.addIceCandidate(data).catch(() => {});
          else pending.push(data);
        }
      },
      onEnd: (s) => finish(s === "declined" ? name + " declined" : name + " stopped watching", false),
    });

    ringTimer = setTimeout(() => finish("No answer"), 60000);
  } catch (e) {
    finish(e.message || "Something went wrong");
  }
};

$("#stop").onclick = () => finish("You stopped sharing");
window.addEventListener("pagehide", () => {
  if (!finished) notifyCallEndKeepalive();
});
window.addEventListener("beforeunload", () => {
  if (!finished) notifyCallEndKeepalive();
});
