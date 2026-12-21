import { originFromRequest, readManifest } from "@/lib/extension";
import { json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = originFromRequest(req);
  const manifest = readManifest();
  const version = String(manifest.version || "1.0.0");
  return json({
    version,
    downloadUrl: `${origin}/api/extension/download`,
    pageUrl: origin,
    notes: "Fixed Copy button, screen-share ended message, OAuth fallback, username input, Delete for me / everyone, Shared delete button, and responsive website.",
  });
}
