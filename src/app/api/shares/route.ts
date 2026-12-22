import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { shares } from "@/db/schema";
import { authenticate, fail, getFriendUser, json, publicUser, rateLimit } from "@/lib/server";
import { formatCloudinaryPath, isCloudinaryConfigured, uploadToCloudinary } from "@/lib/cloudinary";
import { MAX_FILE_BYTES, serializeShares, UPLOAD_DIR } from "@/lib/shares";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function serializeSingleShare(
  r: typeof shares.$inferSelect,
  fromUser: Parameters<typeof publicUser>[0],
  toUser: Parameters<typeof publicUser>[0],
) {
  return {
    id: r.id,
    seq: r.seq,
    kind: r.kind,
    text: r.text,
    fileName: r.fileName,
    mimeType: r.mimeType,
    size: r.size,
    read: !!r.readAt,
    createdAt: r.createdAt,
    from: publicUser(fromUser),
    to: publicUser(toUser),
  };
}

export async function GET(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const box = new URL(req.url).searchParams.get("box") === "sent" ? "sent" : "inbox";
  const rows = await db
    .select()
    .from(shares)
    .where(
      box === "sent"
        ? and(eq(shares.fromUserId, me.id), isNull(shares.deletedBySenderAt))
        : and(eq(shares.toUserId, me.id), isNull(shares.deletedByRecipientAt)),
    )
    .orderBy(desc(shares.seq))
    .limit(50);
  return json({ shares: await serializeShares(rows) });
}

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  if (!rateLimit(`share:${me.id}`, 120, 60_000)) return fail("Slow down a bit", 429);

  const ct = req.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as {
      toUserId?: string;
      text?: string;
      cloudinary?: {
        publicId?: string;
        resourceType?: string;
        secureUrl?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
      };
    };
    const toUserId = String(body.toUserId || "");
    if (!toUserId) return fail("Pick a friend first");
    const friend = await getFriendUser(me.id, toUserId);
    if (!friend) return fail("You can only send to friends", 403);

    const c = body.cloudinary;
    if (c) {
      if (!c.publicId || !c.secureUrl || !/^https:\/\/res\.cloudinary\.com\//.test(c.secureUrl)) {
        return fail("Invalid upload metadata", 400);
      }
      const size = Math.max(0, Number(c.size || 0));
      if (size > MAX_FILE_BYTES) return fail("Files are limited to 25 MB", 413);
      const resourceType = c.resourceType === "image" || c.resourceType === "video" ? c.resourceType : "raw";
      const row = (
        await db
          .insert(shares)
          .values({
            fromUserId: me.id,
            toUserId,
            kind: "file",
            text: (body.text || "").trim().slice(0, 500) || null,
            fileName: (c.fileName || "file").slice(0, 200),
            mimeType: c.mimeType || "application/octet-stream",
            size,
            filePath: formatCloudinaryPath(resourceType, c.publicId, c.secureUrl),
          })
          .returning()
      )[0];
      return json({ share: serializeSingleShare(row, me, friend) });
    }

    const text = String(body.text || "").trim();
    if (!text) return fail("Nothing to send");
    if (text.length > 20000) return fail("Text is too long");
    const kind = /^https?:\/\/\S+$/i.test(text) ? "link" : "text";
    const row = (await db.insert(shares).values({ fromUserId: me.id, toUserId, kind, text }).returning())[0];
    return json({ share: serializeSingleShare(row, me, friend) });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("Invalid form data");
  }
  const toUserId = String(form.get("toUserId") || "");
  if (!toUserId) return fail("Pick a friend first");
  const friend = await getFriendUser(me.id, toUserId);
  if (!friend) return fail("You can only send to friends", 403);

  const file = form.get("file");
  const textRaw = String(form.get("text") || "");

  if (file && typeof file !== "string" && file.size > 0) {
    if (file.size > MAX_FILE_BYTES) return fail("Files are limited to 25 MB", 413);
    let stored: string;
    if (isCloudinaryConfigured()) {
      try {
        stored = await uploadToCloudinary(file);
      } catch (err) {
        console.error(err);
        return fail("Failed to upload file to storage", 502);
      }
    } else if (process.env.VERCEL) {
      return fail("Cloudinary storage is not configured on this server", 500);
    } else {
      await fs.mkdir(UPLOAD_DIR, { recursive: true });
      stored = crypto.randomUUID();
      await fs.writeFile(path.join(UPLOAD_DIR, stored), Buffer.from(await file.arrayBuffer()));
    }
    const row = (
      await db
        .insert(shares)
        .values({
          fromUserId: me.id,
          toUserId,
          kind: "file",
          text: textRaw.trim().slice(0, 500) || null,
          fileName: (file.name || "file").slice(0, 200),
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          filePath: stored,
        })
        .returning()
    )[0];
    return json({ share: serializeSingleShare(row, me, friend) });
  }

  const text = textRaw.trim();
  if (!text) return fail("Nothing to send");
  if (text.length > 20000) return fail("Text is too long");
  const kind = /^https?:\/\/\S+$/i.test(text) ? "link" : "text";
  const row = (await db.insert(shares).values({ fromUserId: me.id, toUserId, kind, text }).returning())[0];
  return json({ share: serializeSingleShare(row, me, friend) });
}
