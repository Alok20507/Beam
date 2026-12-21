import { api } from "./api.js";

export async function getIce() {
  try {
    return (await api("/ice")).iceServers;
  } catch {
    return [{ urls: "stun:stun.l.google.com:19302" }];
  }
}

export function sendSignal(callId, kind, data) {
  return api(`/calls/${callId}/signals`, { method: "POST", body: { kind, payload: JSON.stringify(data) } });
}

/** Polls the server for signaling messages from the other side. Returns a stop() function. */
export function startSignalLoop(callId, { onSignal, onEnd }) {
  let after = 0;
  let stopped = false;
  (async () => {
    while (!stopped) {
      try {
        const r = await api(`/calls/${callId}/signals?after=${after}`);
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
      await new Promise((r) => setTimeout(r, 800));
    }
  })();
  return () => {
    stopped = true;
  };
}
