import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { calls } from "@/db/schema";
import { areFriends, authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { toUserId } = (await req.json().catch(() => ({}))) as { toUserId?: string };
  if (!toUserId) return fail("Pick a friend first");
  if (!(await areFriends(me.id, toUserId))) return fail("You can only share with friends", 403);

  // close any of my previous unfinished sessions
  await db
    .update(calls)
    .set({ status: "ended" })
    .where(and(eq(calls.callerId, me.id), inArray(calls.status, ["ringing", "active"])));

  const call = (await db.insert(calls).values({ callerId: me.id, calleeId: toUserId }).returning())[0];
  return json({ id: call.id });
}
