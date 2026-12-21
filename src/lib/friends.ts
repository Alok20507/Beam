import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { friendships, users } from "@/db/schema";
import { publicUser } from "@/lib/server";

export async function loadFriendState(meId: string) {
  const rows = await db
    .select()
    .from(friendships)
    .where(or(eq(friendships.requesterId, meId), eq(friendships.addresseeId, meId)));

  const otherIds = rows.map((r) => (r.requesterId === meId ? r.addresseeId : r.requesterId));
  const people = otherIds.length
    ? await db.select().from(users).where(or(...otherIds.map((id) => eq(users.id, id))))
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));

  const friends: unknown[] = [];
  const incoming: unknown[] = [];
  const outgoing: unknown[] = [];

  for (const r of rows) {
    const otherId = r.requesterId === meId ? r.addresseeId : r.requesterId;
    const other = byId.get(otherId);
    if (!other) continue;
    if (r.status === "accepted") {
      friends.push({ friendshipId: r.id, ...publicUser(other, { email: true }) });
    } else if (r.addresseeId === meId) {
      incoming.push({ friendshipId: r.id, ...publicUser(other) });
    } else {
      outgoing.push({ friendshipId: r.id, ...publicUser(other) });
    }
  }
  (friends as { online: boolean; username: string }[]).sort(
    (a, b) => Number(b.online) - Number(a.online) || (a.username || "").localeCompare(b.username || ""),
  );
  return { friends, incoming, outgoing };
}

export async function findRelation(a: string, b: string) {
  return (
    await db
      .select()
      .from(friendships)
      .where(
        or(
          and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
          and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
        ),
      )
      .limit(1)
  )[0];
}
