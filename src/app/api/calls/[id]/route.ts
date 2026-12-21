import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { calls, users } from "@/db/schema";
import { authenticate, fail, json, publicUser } from "@/lib/server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/;

async function loadCall(id: string, meId: string) {
  if (!UUID.test(id)) return null;
  const call = (await db.select().from(calls).where(eq(calls.id, id)).limit(1))[0];
  if (!call || (call.callerId !== meId && call.calleeId !== meId)) return null;
  return call;
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const call = await loadCall((await ctx.params).id, me.id);
  if (!call) return fail("Not found", 404);
  const people = await db.select().from(users).where(inArray(users.id, [call.callerId, call.calleeId]));
  const caller = people.find((p) => p.id === call.callerId)!;
  const callee = people.find((p) => p.id === call.calleeId)!;
  const stale = call.status === "ringing" && Date.now() - call.createdAt.getTime() > 60_000;
  return json({
    id: call.id,
    status: stale ? "ended" : call.status,
    role: call.callerId === me.id ? "caller" : "callee",
    caller: publicUser(caller),
    callee: publicUser(callee),
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const call = await loadCall((await ctx.params).id, me.id);
  if (!call) return fail("Not found", 404);
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };

  if (action === "accept") {
    if (call.calleeId !== me.id) return fail("Only the receiver can accept", 403);
    if (call.status !== "ringing" || Date.now() - call.createdAt.getTime() > 60_000)
      return fail("This share has ended", 410);
    await db.update(calls).set({ status: "active" }).where(eq(calls.id, call.id));
  } else if (action === "decline") {
    if (call.calleeId !== me.id) return fail("Only the receiver can decline", 403);
    await db.update(calls).set({ status: "declined" }).where(eq(calls.id, call.id));
  } else if (action === "end") {
    await db.update(calls).set({ status: "ended" }).where(eq(calls.id, call.id));
  } else return fail("Unknown action");
  return json({ ok: true });
}
