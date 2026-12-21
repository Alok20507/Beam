// Synthesizes a crisp, clear Apple-style tri-tone chime via Web Audio API.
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

  const now = ctx.currentTime + 0.015;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.85, now);
  master.connect(ctx.destination);

  // Bright, pleasant ascending chord (E5 -> A5 -> C#6) clearly audible on laptop speakers
  const notes = [
    { freq: 659.25, start: 0.0, dur: 0.22, gain: 0.42 },
    { freq: 880.0, start: 0.09, dur: 0.26, gain: 0.46 },
    { freq: 1108.73, start: 0.18, dur: 0.34, gain: 0.38 },
  ];

  for (const n of notes) {
    // Fundamental sine tone
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(n.freq, now + n.start);
    g.gain.setValueAtTime(0.0001, now + n.start);
    g.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
    osc.connect(g);
    g.connect(master);
    osc.start(now + n.start);
    osc.stop(now + n.start + n.dur + 0.04);

    // Subtle soft harmonic overtone for crispness on small speakers
    const over = ctx.createOscillator();
    const og = ctx.createGain();
    over.type = "triangle";
    over.frequency.setValueAtTime(n.freq * 2, now + n.start);
    og.gain.setValueAtTime(0.0001, now + n.start);
    og.gain.exponentialRampToValueAtTime(n.gain * 0.16, now + n.start + 0.01);
    og.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur * 0.65);
    over.connect(og);
    og.connect(master);
    over.start(now + n.start);
    over.stop(now + n.start + n.dur + 0.04);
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
