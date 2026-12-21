import crypto from "crypto";
import fs from "fs";
import path from "path";

export const EXT_DIR = path.join(process.cwd(), "extension");

export function readManifest(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
}

/** Chrome derives the extension ID from the public key in the manifest. */
export function extensionId(): string {
  const key = String(readManifest().key || "");
  const der = Buffer.from(key, "base64");
  const hex = crypto.createHash("sha256").update(der).digest("hex").slice(0, 32);
  return hex
    .split("")
    .map((c) => String.fromCharCode("a".charCodeAt(0) + parseInt(c, 16)))
    .join("");
}

export function googleClientId() {
  return (process.env.GOOGLE_CLIENT_ID || "").trim();
}

export function googleWebClientId() {
  return (process.env.GOOGLE_WEB_CLIENT_ID || "").trim();
}

export function quickLoginAllowed() {
  const v = process.env.ALLOW_QUICK_LOGIN;
  if (v === "true") return true;
  if (v === "false") return false;
  return !googleClientId();
}

export function originFromRequest(req: Request) {
  const fixed = (process.env.PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (fixed) return fixed;
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host") || new URL(req.url).host;
  const proto =
    h.get("x-forwarded-proto") ||
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : new URL(req.url).protocol.replace(":", ""));
  return `${proto}://${host}`;
}

export function walk(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else out.push(path.relative(base, full));
  }
  return out;
}
