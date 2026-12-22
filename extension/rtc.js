import { api } from "./api.js";

const DEFAULT_ICE = [
  {
    urls: [
      "stun:stun.l.google.com:19302",
      "stun:stun1.l.google.com:19302",
      "stun:stun2.l.google.com:19302",
      "stun:stun.cloudflare.com:3478",
    ],
  },
];

export async function getIce() {
  try {
    return (await api("/ice", { retry: true })).iceServers;
  } catch {
    return DEFAULT_ICE;
  }
}

export function sendSignal(callId, kind, data) {
  return api(`/calls/${callId}/signals`, {
    method: "POST",
    body: { kind, payload: JSON.stringify(data) },
    retry: true,
  });
}

/**
 * Adaptive polling for WebRTC signaling:
 * - 450ms during ringing / ICE handshake (snappy instant connect)
 * - 2000ms once connected (saves 60% Vercel/Neon calls during live share)
 * Returns a stop() function with a .setConnected(bool) helper.
 */
export function startSignalLoop(callId, { onSignal, onStatus, onEnd }) {
  let after = 0;
  let stopped = false;
  let connected = false;
  let lastStatus = "";
  (async () => {
    while (!stopped) {
      try {
        const r = await api(`/calls/${callId}/signals?after=${after}`);
        if (r.status && r.status !== lastStatus) {
          lastStatus = r.status;
          onStatus && onStatus(r.status);
        }
        for (const s of r.signals) {
          after = Math.max(after, s.id);
          await onSignal(s.kind, JSON.parse(s.payload));
        }
        if (r.status === "ended" || r.status === "declined") {
          stopped = true;
          onEnd && onEnd(r.status);
          break;
        }
      } catch (e) {
        if (e.status === 401 || e.status === 404) {
          stopped = true;
          onEnd && onEnd("error");
          break;
        }
      }
      await new Promise((r) => setTimeout(r, connected ? 2000 : 450));
    }
  })();
  const stop = () => {
    stopped = true;
  };
  stop.setConnected = (val) => {
    connected = Boolean(val);
  };
  return stop;
}
