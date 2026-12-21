import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { calls, signals } from "@/db/schema";
import { areFriends, authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/;

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { toUserId, keepExisting, takeoverCallId } = (await req.json().catch(() => ({}))) as {
    toUserId?: string;
    keepExisting?: boolean;
    takeoverCallId?: string;
  };
  if (!toUserId) return fail("Pick a friend first");
  if (!(await areFriends(me.id, toUserId))) return fail("You can only share with friends", 403);

  // Close previous unfinished sessions unless inviting another friend into an active share
  if (!keepExisting) {
    await db
      .update(calls)
      .set({ status: "ended" })
      .where(and(eq(calls.callerId, me.id), inArray(calls.status, ["ringing", "active"])));
  }

  const call = (await db.insert(calls).values({ callerId: me.id, calleeId: toUserId }).returning())[0];

  // Meet/Zoom-style presenter handoff: notify old presenter to stop and let them watch
  if (takeoverCallId && UUID.test(takeoverCallId)) {
    const oldCall = (await db.select().from(calls).where(eq(calls.id, takeoverCallId)).limit(1))[0];
    if (oldCall && (oldCall.callerId === me.id || oldCall.calleeId === me.id)) {
      await db.insert(signals).values({
        callId: oldCall.id,
        fromUserId: me.id,
        kind: "takeover",
        payload: JSON.stringify({ newCallId: call.id, byName: me.name || me.username || "A friend" }),
      });
      await db.update(calls).set({ status: "ended" }).where(eq(calls.id, oldCall.id));
    }
  }

  return json({ id: call.id });
}
