import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { shares } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const body = (await req.json().catch(() => ({}))) as { fromUserId?: string };
  const fromUserId = typeof body.fromUserId === "string" && /^[0-9a-f-]{36}$/.test(body.fromUserId)
    ? body.fromUserId
    : null;
  const whereClause = fromUserId
    ? and(eq(shares.toUserId, me.id), eq(shares.fromUserId, fromUserId), isNull(shares.readAt), isNull(shares.deletedByRecipientAt))
    : and(eq(shares.toUserId, me.id), isNull(shares.readAt), isNull(shares.deletedByRecipientAt));
  await db.update(shares).set({ readAt: new Date() }).where(whereClause);
  return json({ ok: true });
}
