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
    notes: "Fixed startup spinner bug in Shared vault, resilient offline retry UI, and major screen share upgrade (mic no longer blanks video, Crisp text/Balanced/Smooth presets, Picture-in-Picture, live timer, ICE reconnect, faster handshake & 60% fewer live calls).",
  });
}
