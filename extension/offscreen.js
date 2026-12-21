// Synthesizes a clean, subtle two-note notification chime via Web Audio API.
let ctx = null;

function playChime() {
  if (!ctx) {
    const AudioCtx = self.AudioContext || self.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = new AudioCtx();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});

  const now = ctx.currentTime;
  const notes = [
    { freq: 1174.66, start: 0, dur: 0.16, gain: 0.12 }, // D6
    { freq: 1760.0, start: 0.085, dur: 0.24, gain: 0.1 }, // A6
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
    osc.stop(now + n.start + n.dur + 0.02);
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "play-tone") {
    try {
      playChime();
    } catch {}
  }
});
