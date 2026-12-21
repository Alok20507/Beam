export const dynamic = "force-dynamic";

const features = [
  {
    t: "1-on-1 Chats",
    d: "Apple Messages–style conversations with instant sending, day dividers, exact timestamps, and Delete for me or everyone.",
  },
  {
    t: "Files & Photos",
    d: "Drag, drop, or paste screenshots straight into chat. Uploaded directly via Cloudinary and auto-deleted when removed.",
  },
  {
    t: "Shared Vault",
    d: "Every file, photo, and link lives neatly in one compact list with All, Files, and Links filters — zero text clutter.",
  },
  {
    t: "Peer-to-Peer Screen Share",
    d: "Meet-style controls with mic mute, screen switch, invite multiple friends, and instant presenter handoff — no meeting links.",
  },
  {
    t: "Smart Alerts & Chime",
    d: "Audible tri-tone chime, crisp red 3+ toolbar badge, system notifications, and automatic idle sleep to stay fast and free.",
  },
  {
    t: "Synced to the Cloud",
    d: "Sign in with Google or switch accounts anytime. Your chats, friends, and links follow you even if Chrome is reinstalled.",
  },
];

const steps = [
  ["Download", "Grab beam-extension.zip below and unzip it anywhere."],
  ["Open Extensions", "Visit chrome://extensions and turn on Developer mode."],
  ["Load unpacked", "Click “Load unpacked” and choose the beam-extension folder."],
  ["Pin & sign in", "Pin Beam, sign in with Google, and pick your @name."],
];

export default function Home() {
  return (
    <main className="min-h-screen bg-white text-[#1d1d1f]">
      <nav className="sticky top-0 z-20 border-b border-black/5 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-5 sm:px-8 lg:px-12 text-sm">
          <a href="#" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
            <img src="/icon.png" alt="Beam" width={22} height={22} className="h-[22px] w-[22px] rounded-[6px]" />
            <span>Beam</span>
            <span className="hidden rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#6e6e73] sm:inline">
              v1.1.0
            </span>
          </a>
          <div className="flex items-center gap-3 sm:gap-6 text-[#6e6e73]">
            <a href="#features" className="hidden hover:text-black sm:inline">Features</a>
            <a href="#install" className="hidden hover:text-black sm:inline">Install</a>
            <a
              href="/api/extension/download"
              className="shrink-0 rounded-full bg-black px-3.5 py-1.5 text-xs sm:text-sm font-medium text-white hover:opacity-85"
            >
              Download
            </a>
          </div>
        </div>
      </nav>

      <section className="mx-auto max-w-7xl px-5 pb-16 pt-12 text-center sm:px-8 sm:pb-24 sm:pt-20 lg:px-12">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#f5f5f7] px-3.5 py-1 text-xs sm:text-sm font-medium text-[#6e6e73]">
          <span>For Chrome on Mac, Windows &amp; Linux</span>
        </div>
        <h1 className="hero-title mx-auto max-w-4xl">
          Share anything.
          <br />
          <span className="text-[#86868b]">Without opening WhatsApp.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-base sm:text-xl leading-relaxed text-[#6e6e73]">
          Chat 1-on-1, drop files &amp; screenshots, send clipboard &amp; links, and share your screen live — right from
          the Chrome toolbar.
        </p>
        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <a href="/api/extension/download" className="btn-black w-full sm:w-auto">
            Download for Chrome
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />
            </svg>
          </a>
          <a href="#install" className="btn-light w-full sm:w-auto">How to install</a>
        </div>
        <p className="mt-4 text-xs sm:text-sm text-[#86868b]">
          Free · Private · Install in under a minute · In-app update alerts
        </p>

        {/* 3-screen responsive extension preview */}
        <div className="mx-auto mt-12 grid max-w-6xl place-items-center gap-7 sm:mt-16 lg:grid-cols-3 lg:items-stretch lg:gap-8">
          {/* Preview 1: Chats List */}
          <div className="mock text-left">
            <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
              <span className="flex items-center gap-2 text-base font-bold tracking-tight">
                <img src="/icon.png" alt="Beam" width={18} height={18} className="h-[18px] w-[18px] rounded-[5px]" />
                Beam
              </span>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-[#24242a] text-[10px] font-semibold">
                ME
              </span>
            </div>
            <div className="flex-1 px-3 pb-3 pt-1">
              <div className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-widest text-[#98989f]">
                Chats
              </div>
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#16161a]">
                {[
                  { i: "SA", n: "Sara", p: "Just shared the Figma link", t: "4:24 PM", u: 2, on: true },
                  { i: "JO", n: "Jonas", p: "You: Sent deck.pdf", t: "2:10 PM", u: 0, on: true },
                  { i: "MA", n: "Maya", p: "Let's hop on a screen share", t: "Yesterday", u: 0, on: false },
                ].map((c, idx) => (
                  <div
                    key={c.n}
                    className={`flex items-center gap-2.5 px-3 py-2.5 ${idx ? "border-t border-white/10" : ""}`}
                  >
                    <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#24242a] text-[11px] font-semibold">
                      {c.i}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#16161a] ${
                          c.on ? "bg-[#30d158]" : "bg-[#6e6e73]"
                        }`}
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold">{c.n}</span>
                        <span className="shrink-0 text-[10px] text-[#98989f]">{c.t}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-[11.5px] text-[#98989f]">{c.p}</span>
                        {c.u > 0 ? (
                          <span className="grid h-4 min-w-[16px] shrink-0 place-items-center rounded-full bg-[#ff3b30] px-1 text-[9.5px] font-bold text-white">
                            {c.u}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 border-t border-white/10 px-2 py-2 text-center text-[10px] text-[#98989f]">
              <span className="font-semibold text-white">Chats</span>
              <span>Shared</span>
              <span>Friends</span>
            </div>
          </div>

          {/* Preview 2: Simple Chit-Chat */}
          <div className="mock text-left lg:scale-[1.04]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="text-sm text-[#98989f]">‹</span>
                <span className="relative grid h-8 w-8 place-items-center rounded-full bg-[#24242a] text-[10.5px] font-semibold">
                  SA
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#08080a] bg-[#30d158]" />
                </span>
                <div>
                  <div className="text-[13px] font-semibold leading-tight">Sara</div>
                  <div className="text-[10.5px] text-[#98989f]">Online · @sara</div>
                </div>
              </div>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-white/5 text-[11px] text-[#98989f]">
                ▣
              </span>
            </div>

            <div className="flex-1 space-y-2 px-3 py-3.5 text-[12px]">
              <div className="mx-auto w-fit rounded-full bg-[#16161a] px-2.5 py-0.5 text-[9.5px] font-semibold text-[#98989f]">
                Today
              </div>
              <div className="flex flex-col items-start">
                <div className="rounded-[16px] rounded-bl-[5px] border border-white/10 bg-[#16161a] px-3 py-1.5">
                  Hey! Did you get the link?
                </div>
                <span className="mt-0.5 px-1 text-[9.5px] text-[#98989f]">4:21 PM</span>
              </div>
              <div className="flex flex-col items-end">
                <div className="rounded-[16px] rounded-br-[5px] bg-white px-3 py-1.5 font-medium text-[#08080a]">
                  Yep, sending the preview now
                </div>
                <span className="mt-0.5 px-1 text-[9.5px] text-[#98989f]">4:22 PM ✓</span>
              </div>
              <div className="flex flex-col items-start">
                <div className="w-[88%] rounded-[15px] rounded-bl-[5px] border border-white/10 bg-[#16161a] p-1.5">
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                    <span className="text-xs opacity-70">🔗</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-semibold">figma.com</div>
                      <div className="truncate text-[9.5px] text-[#98989f]">https://figma.com/file/launch</div>
                    </div>
                    <span className="text-[10px] opacity-60">↗</span>
                  </div>
                </div>
                <span className="mt-0.5 px-1 text-[9.5px] text-[#98989f]">4:24 PM</span>
              </div>
              <div className="flex flex-col items-end">
                <div className="rounded-[16px] rounded-br-[5px] bg-white px-3 py-1.5 font-medium text-[#08080a]">
                  Looks super clean!
                </div>
                <span className="mt-0.5 px-1 text-[9.5px] text-[#98989f]">4:25 PM ✓</span>
              </div>
            </div>

            <div className="border-t border-white/10 px-3 pb-3 pt-2">
              <div className="mb-2 flex gap-1.5 text-[10px] font-medium">
                {["Clipboard", "This tab", "File"].map((label) => (
                  <span key={label} className="rounded-full bg-[#16161a] px-2.5 py-0.5 text-[#f5f5f7]">
                    {label}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 truncate rounded-full border border-white/10 bg-[#16161a] px-3 py-1.5 text-[11.5px] text-[#98989f]">
                  Message or paste screenshot…
                </div>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-black">
                  ↑
                </span>
              </div>
            </div>
          </div>

          {/* Preview 3: Shared Vault */}
          <div className="mock text-left">
            <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
              <span className="flex items-center gap-2 text-base font-bold tracking-tight">
                <img src="/icon.png" alt="Beam" width={18} height={18} className="h-[18px] w-[18px] rounded-[5px]" />
                Beam
              </span>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-[#24242a] text-[10px] font-semibold">
                ME
              </span>
            </div>
            <div className="flex-1 px-3 pb-3 pt-1">
              <div className="mb-3 grid grid-cols-3 rounded-xl bg-[#16161a] p-0.5 text-center text-[11px] font-medium text-[#98989f]">
                <span className="rounded-[9px] bg-[#24242a] py-1 font-semibold text-white">All</span>
                <span className="py-1">Files</span>
                <span className="py-1">Links</span>
              </div>
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#16161a]">
                {[
                  { ic: "📄", t: "launch-deck.pdf", m: "To @jonas · 2.4 MB · Today" },
                  { ic: "🔗", t: "figma.com", m: "@sara · Today, 4:24 PM" },
                  { ic: "🖼", t: "mockup-final.png", m: "@maya · 840 KB · Yesterday" },
                  { ic: "🔗", t: "github.com", m: "To @sara · Dec 20" },
                ].map((item, idx) => (
                  <div
                    key={item.t}
                    className={`flex items-center gap-2.5 px-3 py-2.5 ${idx ? "border-t border-white/10" : ""}`}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#24242a] text-sm">
                      {item.ic}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-semibold">{item.t}</div>
                      <div className="truncate text-[10px] text-[#98989f]">{item.m}</div>
                    </div>
                    <span className="text-[11px] text-[#98989f]">↗</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 border-t border-white/10 px-2 py-2 text-center text-[10px] text-[#98989f]">
              <span>Chats</span>
              <span className="font-semibold text-white">Shared</span>
              <span>Friends</span>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="bg-[#f5f5f7] py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-12">
          <h2 className="mb-3 text-center text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
            Everything you share. One tap.
          </h2>
          <p className="mx-auto mb-10 max-w-xl text-center text-base sm:mb-12 sm:text-lg text-[#6e6e73]">
            Built to feel native, instant, and distraction-free across every desktop browser.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.t} className="rounded-3xl bg-white p-6 sm:p-7">
                <h3 className="mb-2 text-lg sm:text-xl font-semibold tracking-tight">{f.t}</h3>
                <p className="text-[14.5px] sm:text-[15px] leading-relaxed text-[#6e6e73]">{f.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
        <h2 className="mb-3 text-center text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
          Connecting is effortless.
        </h2>
        <p className="mx-auto mb-10 max-w-xl text-center text-base sm:mb-12 sm:text-lg text-[#6e6e73]">
          Two ways to add friends. Pick whichever is faster.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card-apple">
            <p className="mb-2 text-xs sm:text-sm font-semibold uppercase tracking-wider text-[#6e6e73]">By name</p>
            <h3 className="mb-3 text-2xl font-semibold tracking-tight">Search @name or Gmail</h3>
            <p className="text-[15px] leading-relaxed text-[#6e6e73]">
              Everyone picks a unique @username (no duplicates allowed). Search it, tap Add, and accept from the
              toolbar.
            </p>
          </div>
          <div className="card-apple text-center md:text-left">
            <p className="mb-2 text-xs sm:text-sm font-semibold uppercase tracking-wider text-[#6e6e73]">By code</p>
            <h3 className="mb-3 text-2xl font-semibold tracking-tight">Read out 4 digits</h3>
            <div className="mb-3 text-4xl font-bold tracking-[0.2em] sm:text-6xl">4 8 2 1</div>
            <p className="text-[15px] leading-relaxed text-[#6e6e73]">
              Your one-time code refreshes every 10 minutes. Your friend enters it and you&apos;re instantly connected.
            </p>
          </div>
        </div>
      </section>

      <section id="install" className="bg-[#08080a] py-16 text-white sm:py-24">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-12">
          <h2 className="mb-10 text-center text-3xl font-bold tracking-tight sm:mb-12 sm:text-4xl md:text-5xl">
            Install in four steps.
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([t, d], i) => (
              <div key={t} className="rounded-3xl border border-white/10 bg-[#16161a] p-6">
                <div className="mb-4 text-3xl font-bold text-[#6e6e73] sm:mb-6 sm:text-4xl">{i + 1}</div>
                <h3 className="mb-1 text-lg font-semibold">{t}</h3>
                <p className="text-[14.5px] leading-relaxed text-[#98989f]">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 text-center sm:mt-12">
            <a
              href="/api/extension/download"
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-7 py-3.5 font-semibold text-black hover:opacity-85 sm:w-auto"
            >
              Download beam-extension.zip (v1.1.0)
            </a>
            <p className="mt-4 text-xs sm:text-sm text-[#98989f]">
              Send the same zip to your friends — works identically on Mac, Windows, and Linux.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-black/5 px-4 py-10 text-center text-xs sm:text-sm text-[#86868b]">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
          <span>Beam v1.1.0 · Made for sharing fast.</span>
          <span className="hidden sm:inline">·</span>
          <a href="/privacy" className="hover:text-black">Privacy</a>
          <span>·</span>
          <a href="/terms" className="hover:text-black">Terms</a>
        </div>
      </footer>
    </main>
  );
}
