import crypto from "crypto";

const PREFIX = "cloudinary:";

export function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );
}

function getConfig() {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || "").trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary environment variables are missing");
  }
  return { cloudName, apiKey, apiSecret };
}

function signParams(params: Record<string, string>, apiSecret: string) {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return crypto
    .createHash("sha1")
    .update(sorted + apiSecret)
    .digest("hex");
}

export function isCloudinaryPath(filePath: string | null | undefined): filePath is string {
  return Boolean(filePath && filePath.startsWith(PREFIX));
}

export function parseCloudinaryPath(filePath: string) {
  // Format: cloudinary:<resourceType>:<publicId>|<secureUrl>
  const body = filePath.slice(PREFIX.length);
  const sep = body.indexOf("|");
  const meta = sep >= 0 ? body.slice(0, sep) : body;
  const secureUrl = sep >= 0 ? body.slice(sep + 1) : "";
  const colon = meta.indexOf(":");
  const resourceType = colon >= 0 ? meta.slice(0, colon) : "raw";
  const publicId = colon >= 0 ? meta.slice(colon + 1) : meta;
  return { resourceType, publicId, secureUrl };
}

export function formatCloudinaryPath(resourceType: string, publicId: string, secureUrl: string) {
  return `${PREFIX}${resourceType}:${publicId}|${secureUrl}`;
}

export function createUploadSignature() {
  const { cloudName, apiKey, apiSecret } = getConfig();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const folder = (process.env.CLOUDINARY_FOLDER || "beam").trim();
  const signature = signParams({ folder, timestamp }, apiSecret);
  return { cloudName, apiKey, timestamp, folder, signature };
}

export async function uploadToCloudinary(file: File): Promise<string> {
  const { cloudName, apiKey, timestamp, folder, signature } = createUploadSignature();

  const form = new FormData();
  form.append("file", file, file.name || "file");
  form.append("api_key", apiKey);
  form.append("timestamp", timestamp);
  form.append("folder", folder);
  form.append("signature", signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Cloudinary upload failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    public_id: string;
    resource_type: string;
    secure_url: string;
  };
  return formatCloudinaryPath(data.resource_type, data.public_id, data.secure_url);
}

export async function deleteFromCloudinary(filePath: string): Promise<void> {
  if (!isCloudinaryConfigured() || !isCloudinaryPath(filePath)) return;
  const { cloudName, apiKey, apiSecret } = getConfig();
  const { resourceType, publicId } = parseCloudinaryPath(filePath);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const paramsToSign = { public_id: publicId, timestamp };
  const signature = signParams(paramsToSign, apiSecret);

  const form = new FormData();
  form.append("public_id", publicId);
  form.append("api_key", apiKey);
  form.append("timestamp", timestamp);
  form.append("signature", signature);

  await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${encodeURIComponent(resourceType)}/destroy`,
    { method: "POST", body: form },
  ).catch(() => {});
}
