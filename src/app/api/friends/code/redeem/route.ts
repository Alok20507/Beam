import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { friendships, inviteCodes, users } from "@/db/schema";
import { authenticate, fail, json, publicUser, rateLimit } from "@/lib/server";
import { findRelation } from "@/lib/friends";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  // 4-digit codes are brute-forceable, so keep attempts tight
  if (!rateLimit(`redeem:${me.id}`, 6, 10 * 60_000)) return fail("Too many tries. Wait a few minutes.", 429);

  const { code } = (await req.json().catch(() => ({}))) as { code?: string };
  if (!code || !/^\d{4}$/.test(code)) return fail("Enter the 4-digit code", 400);

  const row = (
    await db
      .select()
      .from(inviteCodes)
      .where(and(eq(inviteCodes.code, code), gt(inviteCodes.expiresAt, new Date())))
      .limit(1)
  )[0];
  if (!row) return fail("That code is wrong or expired", 404);
  if (row.userId === me.id) return fail("That's your own code", 400);

  const friend = (await db.select().from(users).where(eq(users.id, row.userId)).limit(1))[0];
  if (!friend) return fail("That code is wrong or expired", 404);

  const rel = await findRelation(me.id, friend.id);
  if (rel) await db.update(friendships).set({ status: "accepted" }).where(eq(friendships.id, rel.id));
  else await db.insert(friendships).values({ requesterId: friend.id, addresseeId: me.id, status: "accepted" });

  await db.delete(inviteCodes).where(eq(inviteCodes.code, code));
  return json({ friend: publicUser(friend, { email: true }) });
}
