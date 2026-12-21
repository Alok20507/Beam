import fs from "fs/promises";
import path from "path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { shares } from "@/db/schema";
import { authenticate, fail, json } from "@/lib/server";
import { deleteFromCloudinary, isCloudinaryPath } from "@/lib/cloudinary";
import { UPLOAD_DIR } from "@/lib/shares";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function hardDelete(row: typeof shares.$inferSelect) {
  if (row.filePath) {
    if (isCloudinaryPath(row.filePath)) {
      await deleteFromCloudinary(row.filePath);
    } else {
      await fs.rm(path.join(UPLOAD_DIR, path.basename(row.filePath)), { force: true });
    }
  }
  await db.delete(shares).where(eq(shares.id, row.id));
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail("Not found", 404);

  const row = (await db.select().from(shares).where(eq(shares.id, id)).limit(1))[0];
  if (!row || (row.fromUserId !== me.id && row.toUserId !== me.id)) return fail("Not found", 404);

  const scope = new URL(req.url).searchParams.get("scope") || "me";
  const isSender = row.fromUserId === me.id;

  // Delete for everyone: only the sender may remove a message from both sides
  if (scope === "everyone") {
    if (!isSender) return fail("Only the sender can delete for everyone", 403);
    await hardDelete(row);
    return json({ ok: true, scope: "everyone" });
  }

  // Delete for me: soft-delete on caller's side; physically purge once both sides deleted it
  const now = new Date();
  const nextSender = isSender ? now : row.deletedBySenderAt;
  const nextRecipient = !isSender ? now : row.deletedByRecipientAt;

  if (nextSender && nextRecipient) {
    await hardDelete(row);
  } else {
    await db
      .update(shares)
      .set(isSender ? { deletedBySenderAt: now } : { deletedByRecipientAt: now })
      .where(eq(shares.id, id));
  }
  return json({ ok: true, scope: "me" });
}
