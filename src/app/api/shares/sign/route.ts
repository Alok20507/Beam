import { areFriends, authenticate, fail, json, rateLimit } from "@/lib/server";
import { createUploadSignature, isCloudinaryConfigured } from "@/lib/cloudinary";
import { MAX_FILE_BYTES } from "@/lib/shares";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  if (!rateLimit(`sign:${me.id}`, 120, 60_000)) return fail("Slow down a bit", 429);

  if (!isCloudinaryConfigured()) {
    return json({ direct: false });
  }

  const body = (await req.json().catch(() => ({}))) as { toUserId?: string; size?: number };
  const toUserId = String(body.toUserId || "");
  if (!toUserId) return fail("Pick a friend first");
  if (!(await areFriends(me.id, toUserId))) return fail("You can only send to friends", 403);
  if (typeof body.size === "number" && body.size > MAX_FILE_BYTES) {
    return fail("Files are limited to 25 MB", 413);
  }

  return json({ direct: true, ...createUploadSignature() });
}
