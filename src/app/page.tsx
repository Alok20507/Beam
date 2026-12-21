import { headers } from "next/headers";
import { extensionId, googleClientId, quickLoginAllowed } from "@/lib/extension";

export const dynamic = "force-dynamic";

const features = [
  { t: "Files & images", d: "Drop up to 25 MB. Images can be copied straight to the other person's clipboard." },
  { t: "Links & text", d: "Send the page you're on, or any selection, with a right-click. They open with one tap." },
  { t: "Clipboard", d: "Copy on one computer, tap Clipboard, paste on the other. Mac ⇄ Windows ⇄ Linux." },
  { t: "Screen sharing", d: "Share a tab, window or whole screen, peer-to-peer. No meeting links, no accounts to create." },
  { t: "Real names", d: "Everyone picks a unique @name. Find friends by name or by Gmail address." },
  { t: "4-digit codes", d: "Meeting in person? Read out a 4-digit code and you're connected in a second." },
];

const steps = [
  ["Download", "Grab the zip below and unzip it anywhere."],
  ["Open Extensions", "Go to chrome://extensions and turn on Developer mode."],
  ["Load unpacked", "Click “Load unpacked” and choose the beam-extension folder."],
  ["Pin & sign in", "Pin Beam, click it, and continue with your Google account."],
];

export default async function Home() {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  const origin = (process.env.PUBLIC_URL || `${proto}://${host}`).replace(/\/$/, "");
  const google = !!googleClientId();
  const quick = quickLoginAllowed();
  const extId = extensionId();

  return (
    <main className="min-h-screen bg-white text-[#1d1d1f]">
      <nav className="sticky top-0 z-20 border-b border-black/5 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-12 max-w-5xl items-center justify-between px-6 text-sm">
          <span className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid h-5 w-5 place-items-center rounded-md bg-black">
              <span className="h-2 w-2 rounded-full bg-white" />
            </span>
            Beam
          </span>
          <div className="flex items-center gap-6 text-[#6e6e73]">
            <a href="#features" className="hover:text-black">Features</a>
            <a href="#install" className="hover:text-black">Install</a>
            <a href="#host" className="hover:text-black">Host</a>
            <a href="/api/extension/download" className="rounded-full bg-black px-3 py-1 font-medium text-white">
              Download
            </a>
          </div>
        </div>
      </nav>

      <section className="mx-auto max-w-5xl px-6 pb-20 pt-20 text-center">
        <p className="mb-4 text-sm font-medium text-[#6e6e73]">For Chrome on Mac, Windows &amp; Linux</p>
        <h1 className="hero-title">
          Share anything.
          <br />
          <span className="text-[#86868b]">Without opening WhatsApp.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-xl text-[#6e6e73]">
          Send files, links, your clipboard and your screen to a friend&apos;s computer in one click. Right from the
          toolbar.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <a href="/api/extension/download" className="btn-black">
            Download for Chrome
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />
            </svg>
          </a>
          <a href="#install" className="btn-light">How to install</a>
        </div>
        <p className="mt-4 text-sm text-[#86868b]">Free · Not on the Web Store · Install in under a minute</p>

        {/* popup mock */}
        <div className="mt-16 flex justify-center">
          <div className="mock text-left">
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <span className="text-xl font-bold tracking-tight">Beam</span>
              <span className="grid h-8 w-8 place-items-center rounded-full bg-[#e8e8ed] text-xs font-semibold">AK</span>
            </div>
            <div className="px-4 pb-4">
              <p className="mb-2 mt-3 text-[11px] font-semibold uppercase tracking-widest text-[#6e6e73]">To</p>
              <div className="flex gap-2">
                <span className="flex items-center gap-2 rounded-full bg-black py-1 pl-1 pr-3 text-sm font-medium text-white">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-white text-[10px] font-bold text-black">SA</span>
                  @sara
                </span>
                <span className="flex items-center gap-2 rounded-full bg-[#f5f5f7] py-1 pl-1 pr-3 text-sm font-medium">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-[#e8e8ed] text-[10px] font-bold">JO</span>
                  @jonas
                </span>
              </div>
              <div className="mt-3 rounded-2xl bg-[#f5f5f7] p-3 text-sm text-[#6e6e73]">
                https://figma.com/file/launch-plan
                <div className="h-8" />
              </div>
              <div className="my-3 grid grid-cols-4 gap-2 text-center text-[11px] font-medium">
                {["Clipboard", "This tab", "File", "Screen"].map((x) => (
                  <div key={x} className="rounded-2xl bg-[#f5f5f7] px-1 py-3">
                    <div className="mx-auto mb-1.5 h-4 w-4 rounded bg-black/80" />
                    {x}
                  </div>
                ))}
              </div>
              <div className="rounded-full bg-black py-3 text-center text-[15px] font-semibold text-white">Send</div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="bg-[#f5f5f7] py-24">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="mb-12 text-center text-4xl font-bold tracking-tight md:text-5xl">Everything you share. One tap.</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {features.map((f) => (
              <div key={f.t} className="rounded-3xl bg-white p-7">
                <h3 className="mb-2 text-xl font-semibold tracking-tight">{f.t}</h3>
                <p className="text-[15px] leading-relaxed text-[#6e6e73]">{f.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-24">
        <h2 className="mb-3 text-center text-4xl font-bold tracking-tight md:text-5xl">Connecting is effortless.</h2>
        <p className="mx-auto mb-12 max-w-xl text-center text-lg text-[#6e6e73]">Two ways to become friends. Pick whichever is faster.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card-apple">
            <p className="mb-2 text-sm font-semibold text-[#6e6e73]">By name</p>
            <h3 className="mb-3 text-2xl font-semibold tracking-tight">Search @name or Gmail</h3>
            <p className="text-[#6e6e73]">Every person picks a unique name the first time they sign in. Search it, tap Add, and your friend accepts from their toolbar.</p>
          </div>
          <div className="card-apple text-center md:text-left">
            <p className="mb-2 text-sm font-semibold text-[#6e6e73]">By code</p>
            <h3 className="mb-3 text-2xl font-semibold tracking-tight">Read out 4 digits</h3>
            <div className="mb-3 text-6xl font-bold tracking-[0.2em]">4 8 2 1</div>
            <p className="text-[#6e6e73]">Your code refreshes every 10 minutes and works once. Your friend types it and you&apos;re instantly connected.</p>
          </div>
        </div>
      </section>

      <section id="install" className="bg-black py-24 text-white">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="mb-12 text-center text-4xl font-bold tracking-tight md:text-5xl">Install in four steps.</h2>
          <div className="grid gap-4 md:grid-cols-4">
            {steps.map(([t, d], i) => (
              <div key={t} className="rounded-3xl bg-[#1c1c1e] p-6">
                <div className="mb-6 text-4xl font-bold text-[#6e6e73]">{i + 1}</div>
                <h3 className="mb-1 text-lg font-semibold">{t}</h3>
                <p className="text-[15px] text-[#98989d]">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 text-center">
            <a href="/api/extension/download" className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 font-semibold text-black hover:opacity-85">
              Download beam-extension.zip
            </a>
            <p className="mt-4 text-sm text-[#98989d]">Send the same zip to your friend. Same file for Mac and Windows.</p>
          </div>
        </div>
      </section>

      <section id="host" className="mx-auto max-w-3xl px-6 py-24">
        <h2 className="mb-2 text-3xl font-bold tracking-tight">For the host</h2>
        <p className="mb-8 text-[#6e6e73]">Status of this server. Only you need to look at this.</p>

        <div className="divide-y divide-black/5 overflow-hidden rounded-3xl bg-[#f5f5f7]">
          <Row label="Server URL (baked into the zip)" value={origin} />
          <Row label="Sign-in mode" value={google ? "Verified Google sign-in" : quick ? "Quick mode (Chrome profile email, unverified)" : "Disabled"} />
          <Row label="Extension ID" value={extId} />
        </div>

        <div className="mt-6 rounded-3xl border border-black/10 p-6 text-[15px] leading-relaxed text-[#424245]">
          <h3 className="mb-2 text-lg font-semibold text-black">Turn on verified Google sign-in (recommended)</h3>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              In <b>Google Cloud Console → APIs &amp; Services → Credentials</b>, create an <b>OAuth client ID</b> of type{" "}
              <b>Chrome extension</b>.
            </li>
            <li>
              For <b>Item ID</b> paste: <code className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[13px]">{extId}</code>
            </li>
            <li>
              Add the environment variable <code className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[13px]">GOOGLE_CLIENT_ID</code> to this server with the
              client ID, then re-download the zip. In OAuth consent screen add you and your friends as test users (or publish the app).
            </li>
          </ol>
          <p className="mt-4 text-sm text-[#6e6e73]">
            Without it, Beam runs in quick mode: it trusts the email Chrome reports. Fine for friends, but anyone who knows an email could claim it first.
            Optional env vars: <code>PUBLIC_URL</code>, <code>TURN_URL</code> / <code>TURN_USERNAME</code> / <code>TURN_CREDENTIAL</code> (helps screen sharing across strict networks).
          </p>
        </div>
      </section>

      <footer className="border-t border-black/5 py-10 text-center text-sm text-[#86868b]">
        Beam · Made for sharing fast.
      </footer>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 px-6 py-4 md:flex-row md:items-center md:justify-between">
      <span className="text-sm text-[#6e6e73]">{label}</span>
      <span className="break-all font-mono text-sm font-medium">{value}</span>
    </div>
  );
}
