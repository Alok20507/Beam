import path from "path";
import { eq, or } from "drizzle-orm";
import { db } from "@/db";
import { users, type Share } from "@/db/schema";
import { publicUser } from "@/lib/server";

export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), ".uploads");
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export async function serializeShares(rows: Share[]) {
  const ids = Array.from(new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId])));
  const people = ids.length ? await db.select().from(users).where(or(...ids.map((i) => eq(users.id, i)))) : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq,
    kind: r.kind,
    text: r.text,
    fileName: r.fileName,
    mimeType: r.mimeType,
    size: r.size,
    read: !!r.readAt,
    createdAt: r.createdAt,
    from: byId.get(r.fromUserId) ? publicUser(byId.get(r.fromUserId)!) : null,
    to: byId.get(r.toUserId) ? publicUser(byId.get(r.toUserId)!) : null,
  }));
}
