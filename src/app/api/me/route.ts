import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { authenticate, fail, hashToken, json, publicUser, USERNAME_RE } from "@/lib/server";

export const dynamic = "force-dynamic";

function me(u: typeof users.$inferSelect) {
  return { ...publicUser(u, { email: true }), verified: u.verified };
}

export async function GET(req: Request) {
  const user = await authenticate(req);
  if (!user) return fail("Unauthorized", 401);
  return json({ user: me(user) });
}

export async function PATCH(req: Request) {
  const user = await authenticate(req);
  if (!user) return fail("Unauthorized", 401);
  const body = (await req.json().catch(() => ({}))) as { username?: string; name?: string };

  const patch: Partial<typeof users.$inferInsert> = {};
  if (typeof body.name === "string") patch.name = body.name.trim().slice(0, 60);
  if (typeof body.username === "string") {
    const username = body.username.trim().replace(/^@/, "").toLowerCase();
    if (!USERNAME_RE.test(username))
      return fail("Use 3–20 letters, numbers, dots or underscores", 400);
    const taken = (await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1))[0];
    if (taken && taken.id !== user.id) return fail("That name is taken", 409);
    patch.username = username;
  }
  if (!Object.keys(patch).length) return json({ user: me(user) });
  try {
    const updated = (await db.update(users).set(patch).where(eq(users.id, user.id)).returning())[0];
    return json({ user: me(updated) });
  } catch {
    return fail("That name is taken", 409);
  }
}

export async function DELETE(req: Request) {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  return json({ ok: true });
}
