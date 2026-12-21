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
    notes: "Meet-style screen share controls (mic mute, switch screen, invite friends, presenter handoff), cleaner Shared photo grid, minimal Profile, green Apple toasts, and widescreen website.",
  });
}
