import { api, API_BASE } from "./api.js";
import { getIce, sendSignal, startSignalLoop } from "./rtc.js";
import { copyImageBlob, saveBlob } from "./ui.js";

const $ = (s) => document.querySelector(s);
const callId = new URLSearchParams(location.search).get("call");
let pc, stopLoop, ended = false, wasConnected = false;
const pending = [];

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

function setStatus(t) {
  $("#status").textContent = t;
}

function over(msg) {
  ended = true;
  stopLoop && stopLoop();
  pc && pc.close();
  $("#stage").classList.remove("hidden");
  $("#ask").classList.add("hidden");
  setStatus(msg);
  $(".live i").style.display = "none";
  $("#video").classList.add("hidden");
  for (const id of ["fs", "copy-frame", "save-frame"]) $("#" + id).classList.add("hidden");
  $("#leave").textContent = "Close tab";
}

async function init() {
  if (!callId) return ($("#title").textContent = "Nothing to watch");
  try {
    const info = await api("/calls/" + callId);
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
    $("#desc").textContent = "Only you will see it. You can leave at any time.";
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

  const iceServers = await getIce();
  pc = new RTCPeerConnection({ iceServers });
  pc.ontrack = (e) => {
    $("#video").srcObject = e.streams[0];
  };
  pc.onicecandidate = (e) => e.candidate && sendSignal(callId, "ice", e.candidate.toJSON()).catch(() => {});
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      wasConnected = true;
      setStatus("Live");
    } else if (pc.connectionState === "failed") {
      api("/calls/" + callId)
        .then((info) => {
          if (info && info.status === "ended") over("Sharing ended");
          else if (wasConnected) over("Sharing ended");
          else over("Connection failed. Networks may be blocking direct connections.");
        })
        .catch(() => over(wasConnected ? "Sharing ended" : "Connection failed. Networks may be blocking direct connections."));
    } else if (pc.connectionState === "disconnected") {
      setStatus("Reconnecting…");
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

$("#leave").onclick = async () => {
  if (!ended && callId) {
    ended = true;
    try {
      await api(`/calls/${callId}`, { method: "POST", body: { action: "end" } });
    } catch {}
  }
  window.close();
};
window.addEventListener("pagehide", notifyCallEndKeepalive);
window.addEventListener("beforeunload", notifyCallEndKeepalive);
$("#fs").onclick = () => $("#video").requestFullscreen();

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
  setStatus("Screenshot copied to clipboard");
  setTimeout(() => setStatus("Live"), 2000);
};
$("#save-frame").onclick = async () => saveBlob(await frameBlob(), "beam-screenshot.png");

init();
