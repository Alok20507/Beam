import { and, eq, ilike, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { friendships, users } from "@/db/schema";
import { authenticate, fail, json, publicUser, rateLimit } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  if (!rateLimit(`search:${me.id}`, 60, 60_000)) return fail("Slow down a bit", 429);

  const q = (new URL(req.url).searchParams.get("q") || "").trim().toLowerCase().replace(/^@/, "");
  if (q.length < 2) return json({ users: [] });

  const isEmail = q.includes("@");
  const safe = q.replace(/[%_\\]/g, "\\$&");
  const rows = await db
    .select()
    .from(users)
    .where(
      and(
        ne(users.id, me.id),
        isEmail ? eq(users.email, q) : or(ilike(users.username, `${safe}%`)),
      ),
    )
    .limit(8);

  const rels = await db
    .select()
    .from(friendships)
    .where(or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id)));

  const out = rows
    .filter((u) => u.username)
    .map((u) => {
      const rel = rels.find((r) => r.requesterId === u.id || r.addresseeId === u.id);
      let relation: "none" | "friend" | "sent" | "received" = "none";
      if (rel) {
        if (rel.status === "accepted") relation = "friend";
        else relation = rel.requesterId === me.id ? "sent" : "received";
      }
      return { ...publicUser(u), relation, friendshipId: rel?.id ?? null };
    });
  return json({ users: out });
}
