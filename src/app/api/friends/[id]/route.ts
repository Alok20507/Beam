import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { friendships } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { id } = await ctx.params;
  await db
    .delete(friendships)
    .where(and(eq(friendships.id, id), or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id))));
  return json({ ok: true });
}
