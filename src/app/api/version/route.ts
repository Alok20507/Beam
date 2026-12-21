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
    notes: "Smart free-tier sleep mode (idle pause + 15s background sync), fixed circular avatar, and hides top avatar inside Profile.",
  });
}
