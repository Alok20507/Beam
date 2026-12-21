import Link from "next/link";

export const metadata = {
  title: "Privacy Policy — Beam",
  description: "Privacy Policy for the Beam Chrome extension and web app.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto min-h-screen max-w-2xl bg-white px-6 py-16 text-[#1d1d1f]">
      <Link href="/" className="mb-10 inline-flex items-center gap-2 text-sm text-[#6e6e73] hover:text-black">
        ← Back to Beam
      </Link>
      <h1 className="mb-2 text-4xl font-bold tracking-tight">Privacy Policy</h1>
      <p className="mb-10 text-sm text-[#6e6e73]">Last updated: December 21, 2026</p>

      <div className="space-y-6 text-[15px] leading-relaxed text-[#424245]">
        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">What Beam collects</h2>
          <p>
            When you sign in with Google, Beam stores your name, email address, and profile picture to create your
            account and let friends find you. You also choose a unique username.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">What you share</h2>
          <p>
            Messages, links, and file metadata you send to friends are stored in our PostgreSQL database. Uploaded files
            are stored securely in Cloudinary and deleted when a share is removed. Screen shares are streamed
            peer-to-peer via WebRTC and are never recorded or stored.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">How your data is used</h2>
          <p>
            Beam uses your data solely to provide the sharing service between you and friends you approve. We do not
            sell your data, run ads, or share your information with third parties for marketing.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">Google API Services</h2>
          <p>
            Beam requests only basic profile scopes (<code>openid</code>, <code>email</code>, and{" "}
            <code>profile</code>) to verify your identity during sign-in.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold text-black">Contact</h2>
          <p>
            For questions or data deletion requests, contact{" "}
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
