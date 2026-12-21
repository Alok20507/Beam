import Link from "next/link";

export const metadata = {
  title: "Terms of Service — Beam",
  description: "Terms of Service for the Beam Chrome extension and web app.",
};

export default function TermsPage() {
  return (
    <main className="mx-auto min-h-screen max-w-2xl bg-white px-6 py-16 text-[#1d1d1f]">
      <Link href="/" className="mb-10 inline-flex items-center gap-2 text-sm text-[#6e6e73] hover:text-black">
        ← Back to Beam
      </Link>
      <h1 className="mb-2 text-4xl font-bold tracking-tight">Terms of Service</h1>
      <p className="mb-10 text-sm text-[#6e6e73]">Last updated: December 21, 2026</p>

      <div className="space-y-6 text-[15px] leading-relaxed text-[#424245]">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">Acceptable use</h2>
          <p>
            Beam is a personal tool for sharing files, links, clipboard text, and screen sessions with friends you
            choose to connect with. Do not use Beam to share unlawful, harmful, or abusive content.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">Your content</h2>
          <p>
            You remain responsible for everything you send or upload through Beam. You may delete sent or received
            shares at any time from inside the extension.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">Availability</h2>
          <p>
            Beam is provided &ldquo;as is&rdquo; without warranties of uninterrupted availability. Service limits
            (such as file size or storage quotas) may change over time.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">Contact</h2>
          <p>
            Questions? Reach out at{" "}
            <a href="mailto:alok070520@gmail.com" className="underline hover:text-black">
              alok070520@gmail.com
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
