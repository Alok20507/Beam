import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, fail, json, publicUser, rateLimit } from "@/lib/server";
import { googleClientId, googleWebClientId, quickLoginAllowed } from "@/lib/extension";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!rateLimit(`login:${ip}`, 30, 60_000)) return fail("Too many attempts", 429);

  const body = (await req.json().catch(() => ({}))) as {
    accessToken?: string;
    email?: string;
    name?: string;
  };

  let email = "";
  let name = "";
  let picture = "";
  let verified = false;

  if (body.accessToken) {
    const allowed = [googleClientId(), googleWebClientId()].filter(Boolean);
    if (!allowed.length) return fail("Google sign-in is not configured on this server", 400);
    const info = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(body.accessToken)}`,
    );
    if (!info.ok) return fail("Google rejected this sign-in", 401);
    const t = (await info.json()) as { aud?: string; azp?: string; email?: string; email_verified?: string | boolean };
    const matched = allowed.some((cid) => t.aud === cid || t.azp === cid);
    if (!matched) return fail("Token was issued for a different app", 401);
    const ui = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${body.accessToken}` },
    });
    if (!ui.ok) return fail("Could not read Google profile", 401);
    const p = (await ui.json()) as { email?: string; email_verified?: boolean; name?: string; picture?: string };
    email = (p.email || t.email || "").toLowerCase();
    if (!email || !(p.email_verified ?? true)) return fail("Google email is not verified", 401);
    name = p.name || "";
    picture = p.picture || "";
    verified = true;
  } else {
    if (!quickLoginAllowed()) return fail("Please sign in with Google", 403);
    email = (body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return fail("A valid email is required", 400);
    name = (body.name || "").trim().slice(0, 60);
  }

  const existing = (await db.select().from(users).where(eq(users.email, email)).limit(1))[0];

  let user = existing;
  if (!existing) {
    user = (
      await db
        .insert(users)
        .values({ email, name: name || email.split("@")[0], picture, verified })
        .returning()
    )[0];
  } else if (verified) {
    user = (
      await db
        .update(users)
        .set({
          verified: true,
          name: name || existing.name,
          picture: picture || existing.picture,
          lastSeen: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning()
    )[0];
  } else if (existing.verified) {
    return fail("This account is protected by Google sign-in", 403);
  }

  const token = await createSession(user.id);
  return json({ token, user: { ...publicUser(user, { email: true }), verified: user.verified } });
}
