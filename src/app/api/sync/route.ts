import { and, asc, count, eq, gt, isNull, max, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { calls, friendships, shares, users } from "@/db/schema";
import { authenticate, fail, json, publicUser, sleep } from "@/lib/server";
import { serializeShares } from "@/lib/shares";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RING_MS = 45_000;

/**
 * Event feed for the extension's background worker.
 * ?since=<seq>  (-1 = just give me the current cursor)
 * ?reqCount=<n> number of incoming friend requests the client already knows
 * ?seenCalls=id,id
 * ?wait=<seconds> long-poll up to 20s
 */
export async function GET(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);

  const sp = new URL(req.url).searchParams;
  const since = Number(sp.get("since") ?? -1);
  const reqCount = Number(sp.get("reqCount") ?? -1);
  const seen = (sp.get("seenCalls") || "").split(",").filter((s) => /^[0-9a-f-]{36}$/.test(s));
  const maxWait = Number(process.env.SYNC_MAX_WAIT_SECONDS ?? (process.env.VERCEL ? 10 : 20));
  const wait = Math.min(Math.max(Number(sp.get("wait") ?? 0), 0), maxWait);
  const deadline = Date.now() + wait * 1000;

  while (true) {
    let newShares: (typeof shares.$inferSelect)[] = [];
    let cursor = since;
    if (since >= 0) {
      newShares = await db
        .select()
        .from(shares)
        .where(and(eq(shares.toUserId, me.id), gt(shares.seq, since), isNull(shares.deletedByRecipientAt)))
        .orderBy(asc(shares.seq))
        .limit(50);
      if (newShares.length) cursor = newShares[newShares.length - 1].seq;
    } else {
      const m = (
        await db
          .select({ m: max(shares.seq) })
          .from(shares)
          .where(and(eq(shares.toUserId, me.id), isNull(shares.deletedByRecipientAt)))
      )[0];
      cursor = m?.m ?? 0;
    }

    const requests = await db
      .select({ f: friendships, u: users })
      .from(friendships)
      .innerJoin(users, eq(users.id, friendships.requesterId))
      .where(and(eq(friendships.addresseeId, me.id), eq(friendships.status, "pending")));

    const ringing = await db
      .select({ c: calls, u: users })
      .from(calls)
      .innerJoin(users, eq(users.id, calls.callerId))
      .where(
        and(
          eq(calls.calleeId, me.id),
          eq(calls.status, "ringing"),
          gt(calls.createdAt, new Date(Date.now() - RING_MS)),
          seen.length ? notInArray(calls.id, seen) : undefined,
        ),
      );

    const changed = newShares.length > 0 || ringing.length > 0 || (reqCount >= 0 && requests.length !== reqCount);

    if (changed || Date.now() >= deadline || req.signal.aborted) {
      const unread = (
        await db
          .select({ n: count() })
          .from(shares)
          .where(and(eq(shares.toUserId, me.id), isNull(shares.readAt), isNull(shares.deletedByRecipientAt)))
      )[0].n;
      return json({
        cursor,
        unread,
        shares: await serializeShares(newShares),
        requests: requests.map((r) => ({ friendshipId: r.f.id, ...publicUser(r.u) })),
        calls: ringing.map((r) => ({ id: r.c.id, from: publicUser(r.u) })),
      });
    }
    await sleep(1500);
  }
}
