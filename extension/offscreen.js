// Synthesizes a clean, subtle two-note notification chime via Web Audio API.
let ctx = null;

async function playChime() {
  if (!ctx) {
    const AudioCtx = self.AudioContext || self.webkitAudioContext;
    if (!AudioCtx) return false;
    ctx = new AudioCtx();
  }
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const notes = [
    { freq: 1174.66, start: 0, dur: 0.16, gain: 0.16 }, // D6
    { freq: 1760.0, start: 0.085, dur: 0.24, gain: 0.14 }, // A6
  ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(n.freq, now + n.start);
    g.gain.setValueAtTime(0.0001, now + n.start);
    g.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now + n.start);
    osc.stop(now + n.start + n.dur + 0.03);
  }
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "play-tone") {
    playChime()
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});
