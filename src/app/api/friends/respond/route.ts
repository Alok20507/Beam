import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { friendships } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { id, accept } = (await req.json().catch(() => ({}))) as { id?: string; accept?: boolean };
  if (!id) return fail("Missing id");
  const where = and(eq(friendships.id, id), eq(friendships.addresseeId, me.id), eq(friendships.status, "pending"));
  if (accept) await db.update(friendships).set({ status: "accepted" }).where(where);
  else await db.delete(friendships).where(where);
  return json({ ok: true });
}
