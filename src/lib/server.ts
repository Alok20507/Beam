import crypto from "crypto";
import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { friendships, sessions, users, type User } from "@/db/schema";

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function fail(message: string, status = 400) {
  return json({ error: message }, status);
}

export function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId });
  return token;
}

export async function authenticate(req: Request): Promise<User | null> {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  const user = rows[0]?.user;
  if (!user) return null;
  if (Date.now() - user.lastSeen.getTime() > 30_000) {
    await db.update(users).set({ lastSeen: new Date() }).where(eq(users.id, user.id));
    user.lastSeen = new Date();
  }
  return user;
}

export const ONLINE_WINDOW_MS = 90_000;

export function publicUser(u: User, opts: { email?: boolean } = {}) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    picture: u.picture,
    online: Date.now() - u.lastSeen.getTime() < ONLINE_WINDOW_MS,
    ...(opts.email ? { email: u.email } : {}),
  };
}

export async function areFriends(a: string, b: string) {
  const rows = await db
    .select({ id: friendships.id })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(
          and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
          and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
        ),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Single-query check that returns the recipient user only if an accepted friendship exists. */
export async function getFriendUser(meId: string, targetId: string): Promise<User | null> {
  const rows = await db
    .select({ user: users })
    .from(friendships)
    .innerJoin(users, eq(users.id, targetId))
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(
          and(eq(friendships.requesterId, meId), eq(friendships.addresseeId, targetId)),
          and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, meId)),
        ),
      ),
    )
    .limit(1);
  return rows[0]?.user ?? null;
}

export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// tiny in-memory rate limiter (per process)
const buckets: Map<string, { count: number; reset: number }> =
  ((globalThis as unknown as { __beamBuckets?: Map<string, { count: number; reset: number }> }).__beamBuckets ??= new Map());

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= max;
}
