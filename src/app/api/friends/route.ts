import { eq } from "drizzle-orm";
import { db } from "@/db";
import { friendships, users } from "@/db/schema";
import { authenticate, fail, json, rateLimit } from "@/lib/server";
import { findRelation, loadFriendState } from "@/lib/friends";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  return json(await loadFriendState(me.id));
}

// Send a friend request by userId, username or exact email
export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  if (!rateLimit(`freq:${me.id}`, 30, 60_000)) return fail("Slow down a bit", 429);
  const body = (await req.json().catch(() => ({}))) as { userId?: string; username?: string; email?: string };

  let target;
  if (body.userId) target = (await db.select().from(users).where(eq(users.id, body.userId)).limit(1))[0];
  else if (body.username)
    target = (
      await db.select().from(users).where(eq(users.username, body.username.trim().replace(/^@/, "").toLowerCase())).limit(1)
    )[0];
  else if (body.email)
    target = (await db.select().from(users).where(eq(users.email, body.email.trim().toLowerCase())).limit(1))[0];

  if (!target) return fail("No one found with that name", 404);
  if (target.id === me.id) return fail("That's you!", 400);

  const rel = await findRelation(me.id, target.id);
  if (rel) {
    if (rel.status === "accepted") return fail("You're already friends", 409);
    if (rel.addresseeId === me.id) {
      await db.update(friendships).set({ status: "accepted" }).where(eq(friendships.id, rel.id));
      return json({ status: "accepted" });
    }
    return fail("Request already sent", 409);
  }
  await db.insert(friendships).values({ requesterId: me.id, addresseeId: target.id });
  return json({ status: "pending" });
}
