import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { shares } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  await db
    .update(shares)
    .set({ readAt: new Date() })
    .where(and(eq(shares.toUserId, me.id), isNull(shares.readAt)));
  return json({ ok: true });
}
