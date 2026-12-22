import fs from "fs/promises";
import path from "path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { shares } from "@/db/schema";
import { authenticate, fail } from "@/lib/server";
import { isCloudinaryPath, parseCloudinaryPath } from "@/lib/cloudinary";
import { UPLOAD_DIR } from "@/lib/shares";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail("Not found", 404);
  const row = (await db.select().from(shares).where(eq(shares.id, id)).limit(1))[0];
  if (!row || !row.filePath || (row.fromUserId !== me.id && row.toUserId !== me.id)) return fail("Not found", 404);
  if (isCloudinaryPath(row.filePath)) {
    const { secureUrl } = parseCloudinaryPath(row.filePath);
    if (!secureUrl) return fail("File is gone", 410);
    const upstream = await fetch(secureUrl);
    if (!upstream.ok) return fail("File is gone", 410);
    const data = new Uint8Array(await upstream.arrayBuffer());
    return new Response(data, {
      headers: {
        "Content-Type": row.mimeType || upstream.headers.get("content-type") || "application/octet-stream",
        "Content-Length": String(data.byteLength),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName || "file")}`,
        "Cache-Control": "private, max-age=86400, immutable",
      },
    });
  }
  let data: Buffer;
  try {
    data = await fs.readFile(path.join(UPLOAD_DIR, path.basename(row.filePath)));
  } catch {
    return fail("File is gone", 410);
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": row.mimeType || "application/octet-stream",
      "Content-Length": String(data.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName || "file")}`,
      "Cache-Control": "private, max-age=86400, immutable",
    },
  });
}
