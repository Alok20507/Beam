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

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail("Not found", 404);
  const row = (await db.select().from(shares).where(eq(shares.id, id)).limit(1))[0];
  if (!row || (row.fromUserId !== me.id && row.toUserId !== me.id)) return fail("Not found", 404);
  if (row.filePath) {
    if (isCloudinaryPath(row.filePath)) {
      await deleteFromCloudinary(row.filePath);
    } else {
      await fs.rm(path.join(UPLOAD_DIR, path.basename(row.filePath)), { force: true });
    }
  }
  await db.delete(shares).where(eq(shares.id, id));
  return json({ ok: true });
}
