// Synthesizes crisp, warm Apple-style send & receive sounds via Web Audio API.
let ctx = null;

async function getCtx() {
  if (!ctx) {
    const AudioCtx = self.AudioContext || self.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => {});
  }
  return ctx;
}

async function playSendPop() {
  const c = await getCtx();
  if (!c) return false;
  const now = c.currentTime + 0.006;

  // Airy upward iMessage-style "pop-whoosh"
  const master = c.createGain();
  master.gain.setValueAtTime(0.75, now);
  master.connect(c.destination);

  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(480, now);
  osc.frequency.exponentialRampToValueAtTime(1180, now + 0.075);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.32, now + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  osc.connect(g);
  g.connect(master);
  osc.start(now);
  osc.stop(now + 0.14);

  // Delicate high glass sparkle
  const ping = c.createOscillator();
  const pg = c.createGain();
  ping.type = "triangle";
  ping.frequency.setValueAtTime(1567.98, now + 0.032);
  pg.gain.setValueAtTime(0.0001, now + 0.032);
  pg.gain.exponentialRampToValueAtTime(0.11, now + 0.042);
  pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
  ping.connect(pg);
  pg.connect(master);
  ping.start(now + 0.032);
  ping.stop(now + 0.15);

  return true;
}

async function playChime() {
  const c = await getCtx();
  if (!c) return false;

  const now = c.currentTime + 0.012;
  const master = c.createGain();
  master.gain.setValueAtTime(0.88, now);
  master.connect(c.destination);

  // Subtle low-pass filter so overtones feel warm & glassy (Apple-like)
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(4200, now);
  filter.connect(master);

  // Bright, warm ascending chime (E5 -> A5 -> C#6)
  const notes = [
    { freq: 659.25, start: 0.0, dur: 0.24, gain: 0.38 },
    { freq: 880.0, start: 0.078, dur: 0.28, gain: 0.44 },
    { freq: 1108.73, start: 0.158, dur: 0.38, gain: 0.34 },
  ];

  for (const n of notes) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(n.freq, now + n.start);
    g.gain.setValueAtTime(0.0001, now + n.start);
    g.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
    osc.connect(g);
    g.connect(filter);
    osc.start(now + n.start);
    osc.stop(now + n.start + n.dur + 0.05);

    const over = c.createOscillator();
    const og = c.createGain();
    over.type = "triangle";
    over.frequency.setValueAtTime(n.freq * 2, now + n.start);
    og.gain.setValueAtTime(0.0001, now + n.start);
    og.gain.exponentialRampToValueAtTime(n.gain * 0.14, now + n.start + 0.009);
    og.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur * 0.62);
    over.connect(og);
    og.connect(filter);
    over.start(now + n.start);
    over.stop(now + n.start + n.dur + 0.05);
  }
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "play-tone") {
    const fn = msg.kind === "send" ? playSendPop : playChime;
    fn()
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});
