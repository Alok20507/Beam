import { and, asc, eq, gt, ne } from "drizzle-orm";
import { db } from "@/db";
import { calls, signals } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";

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
  const after = Number(new URL(req.url).searchParams.get("after") || 0);
  const rows = await db
    .select()
    .from(signals)
    .where(and(eq(signals.callId, call.id), ne(signals.fromUserId, me.id), gt(signals.id, after)))
    .orderBy(asc(signals.id))
    .limit(200);
  return json({
    status: call.status,
    signals: rows.map((r) => ({ id: r.id, kind: r.kind, payload: r.payload })),
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const call = await loadCall((await ctx.params).id, me.id);
  if (!call) return fail("Not found", 404);
  const { kind, payload } = (await req.json().catch(() => ({}))) as { kind?: string; payload?: string };
  if (!kind || !["offer", "answer", "ice", "takeover"].includes(kind) || typeof payload !== "string" || payload.length > 100_000)
    return fail("Bad signal");
  await db.insert(signals).values({ callId: call.id, fromUserId: me.id, kind, payload });
  return json({ ok: true });
}
