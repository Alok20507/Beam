import fs from "fs";
import path from "path";
import JSZip from "jszip";
import {
  EXT_DIR,
  googleClientId,
  googleWebClientId,
  originFromRequest,
  readManifest,
  walk,
} from "@/lib/extension";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const origin = originFromRequest(req);
  const clientId = googleClientId();
  const webClientId = googleWebClientId();
  const zip = new JSZip();
  const root = zip.folder("beam-extension")!;

  for (const rel of walk(EXT_DIR)) {
    const full = path.join(EXT_DIR, rel);
    const posix = rel.split(path.sep).join("/");

    if (posix === "manifest.json") {
      const m = readManifest() as Record<string, unknown>;
      m.host_permissions = [`${origin}/*`];
      if (clientId) {
        m.oauth2 = {
          client_id: clientId,
          scopes: ["openid", "email", "profile"],
        };
      }
      root.file(posix, JSON.stringify(m, null, 2));
    } else if (posix === "config.js") {
      let src = fs.readFileSync(full, "utf8");
      src = src
        .replace("%%API_BASE%%", origin)
        .replace("%%GOOGLE%%", clientId ? "true" : "false")
        .replace("%%WEB_CLIENT_ID%%", webClientId);
      root.file(posix, src);
    } else {
      root.file(posix, fs.readFileSync(full));
    }
  }

  root.file(
    "README.txt",
    `Beam — install steps
1. Unzip this folder.
2. Open chrome://extensions in Chrome.
3. Turn on "Developer mode" (top right).
4. Click "Load unpacked" and pick this beam-extension folder.
5. Pin Beam from the puzzle-piece menu and sign in.

Server: ${origin}
`,
  );

  const buf = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new Response(buf as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="beam-extension.zip"',
      "Cache-Control": "no-store",
    },
  });
}
