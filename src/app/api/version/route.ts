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
    notes: "Cleaner Apple-style Chats, hover bubble actions, Shared files & links vault, clickable Beam logo, and frosted toast alerts.",
  });
}
