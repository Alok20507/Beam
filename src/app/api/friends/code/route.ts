import crypto from "crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db";
import { inviteCodes } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

const TTL_MS = 10 * 60_000;

export async function GET(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const active = (
    await db
      .select()
      .from(inviteCodes)
      .where(and(eq(inviteCodes.userId, me.id), gt(inviteCodes.expiresAt, new Date())))
      .limit(1)
  )[0];
  return json({ code: active?.code ?? null, expiresAt: active?.expiresAt ?? null });
}

// Create (or replace) my 4-digit invite code
export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);

  await db.delete(inviteCodes).where(lt(inviteCodes.expiresAt, new Date()));
  await db.delete(inviteCodes).where(eq(inviteCodes.userId, me.id));

  for (let i = 0; i < 30; i++) {
    const code = String(crypto.randomInt(0, 10000)).padStart(4, "0");
    const expiresAt = new Date(Date.now() + TTL_MS);
    try {
      await db.insert(inviteCodes).values({ code, userId: me.id, expiresAt });
      return json({ code, expiresAt });
    } catch {
      // collision with someone else's active code — try another
    }
  }
  return fail("Could not create a code, try again", 500);
}
