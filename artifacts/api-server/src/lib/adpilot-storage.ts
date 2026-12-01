import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { Storage, type File } from "@google-cloud/storage";

const SIDECAR = "http://127.0.0.1:1106";
const MAX_CAPABILITY_TTL_SECONDS = 15 * 60;
const PRIVATE_OBJECT_PREFIX = "/objects/adpilot/";
type StorageDriver = "replit" | "filesystem";

// Keep Replit's sidecar credential flow unchanged. App Storage owns media
// bytes; MySQL stores only workspace-scoped object paths and metadata.
export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${SIDECAR}/token`,
    type: "external_account",
    credential_source: {
      url: `${SIDECAR}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function privateDirectory(): string {
  const value = process.env.PRIVATE_OBJECT_DIR?.trim().replace(/\/+$/, "");
  if (!value) throw new Error("Private App Storage is not configured.");
  return value;
}

function storageDriver(): StorageDriver {
  const configured = process.env.ADPILOT_STORAGE_DRIVER?.trim().toLowerCase() || "replit";
  if (configured !== "replit" && configured !== "filesystem") {
    throw new Error("ADPILOT_STORAGE_DRIVER must be 'replit' or 'filesystem'.");
  }
  return configured;
}

export function isFilesystemStorage(): boolean {
  return storageDriver() === "filesystem";
}

function filesystemRoot(): string {
  const configured = process.env.ADPILOT_STORAGE_ROOT?.trim();
  if (!configured) throw new Error("ADPILOT_STORAGE_ROOT is not configured.");
  if (!isAbsolute(configured)) {
    throw new Error("ADPILOT_STORAGE_ROOT must be an absolute mounted-volume path.");
  }
  const root = resolve(configured);
  if (root === sep) {
    throw new Error("ADPILOT_STORAGE_ROOT must be a dedicated directory, not the filesystem root.");
  }
  return root;
}

function publicOrigin(): string {
  const configured = process.env.ADPILOT_PUBLIC_URL?.trim();
  if (!configured) throw new Error("ADPILOT_PUBLIC_URL is required for filesystem storage.");
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error("ADPILOT_PUBLIC_URL must be a valid HTTPS origin.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("ADPILOT_PUBLIC_URL must be an HTTPS origin without a path.");
  }
  return url.origin;
}

function storageSigningSecret(): string {
  const secret = process.env.ADPILOT_STORAGE_SIGNING_SECRET?.trim();
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("ADPILOT_STORAGE_SIGNING_SECRET must contain at least 32 bytes.");
  }
  return secret;
}

export function isPrivateStorageConfigured(): boolean {
  try {
    if (storageDriver() === "filesystem") {
      filesystemRoot();
      publicOrigin();
      storageSigningSecret();
      return true;
    }
    return Boolean(process.env.PRIVATE_OBJECT_DIR?.trim());
  } catch {
    return false;
  }
}

function filesystemPath(objectPath: string): string {
  if (!objectPath.startsWith(PRIVATE_OBJECT_PREFIX)) {
    throw new Error("Invalid private object path.");
  }
  const objectName = objectPath.slice("/objects/".length);
  const segments = objectName.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Invalid private object path.");
  }

  const root = filesystemRoot();
  const target = resolve(root, objectName);
  const relativeTarget = relative(root, target);
  if (
    !relativeTarget ||
    relativeTarget === ".." ||
    relativeTarget.startsWith(`..${sep}`) ||
    isAbsolute(relativeTarget)
  ) {
    throw new Error("Invalid private object path.");
  }
  return target;
}

function signatureFor(
  purpose: "upload" | "read",
  objectPath: string,
  contentType: string,
  expiresAt: number,
): string {
  return createHmac("sha256", storageSigningSecret())
    .update([purpose, objectPath, contentType, String(expiresAt)].join("\n"))
    .digest("hex");
}

function validExpiration(expiresAt: string): number | undefined {
  if (!/^\d{1,12}$/.test(expiresAt)) return undefined;
  const value = Number(expiresAt);
  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(value) ||
    value <= now ||
    value > now + MAX_CAPABILITY_TTL_SECONDS
  ) {
    return undefined;
  }
  return value;
}

function signatureMatches(expected: string, actual: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(actual)) return false;
  const expectedBytes = Buffer.from(expected, "hex");
  const actualBytes = Buffer.from(actual, "hex");
  return expectedBytes.length === actualBytes.length &&
    timingSafeEqual(expectedBytes, actualBytes);
}

function capabilityUrl(
  route: string,
  query: Record<string, string>,
): string {
  const url = new URL(route, publicOrigin());
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export function verifyPrivateUploadCapability(
  objectPath: string,
  contentType: string,
  rawExpiresAt: string,
  signature: string,
): boolean {
  if (
    storageDriver() !== "filesystem" ||
    !/^\/objects\/adpilot\/uploads\/[a-f0-9-]{36}\.(?:jpg|png)$/.test(objectPath) ||
    !["image/jpeg", "image/png"].includes(contentType)
  ) {
    return false;
  }
  const expiresAt = validExpiration(rawExpiresAt);
  if (expiresAt === undefined) return false;
  return signatureMatches(
    signatureFor("upload", objectPath, contentType, expiresAt),
    signature,
  );
}

export function verifyPrivateReadCapability(
  objectPath: string,
  rawExpiresAt: string,
  signature: string,
): boolean {
  if (
    storageDriver() !== "filesystem" ||
    !/^\/objects\/adpilot\/media\/[a-f0-9]{32}\.jpg$/.test(objectPath)
  ) {
    return false;
  }
  const expiresAt = validExpiration(rawExpiresAt);
  if (expiresAt === undefined) return false;
  return signatureMatches(
    signatureFor("read", objectPath, "image/jpeg", expiresAt),
    signature,
  );
}

function parsePath(path: string): { bucket: string; objectName: string } {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const [empty, bucket, ...parts] = normalized.split("/");
  if (empty !== "" || !bucket || parts.length === 0 || parts.some((part) => !part)) {
    throw new Error("Invalid App Storage object path.");
  }
  return { bucket, objectName: parts.join("/") };
}

function fileForObjectPath(objectPath: string): File {
  if (!objectPath.startsWith("/objects/")) {
    throw new Error("Invalid App Storage object path.");
  }
  const relative = objectPath.slice("/objects/".length);
  const fullPath = `${privateDirectory()}/${relative}`;
  const parsed = parsePath(fullPath);
  return objectStorageClient.bucket(parsed.bucket).file(parsed.objectName);
}

async function signUrl(
  objectPath: string,
  method: "GET" | "PUT",
  ttlSeconds: number,
): Promise<string> {
  const file = fileForObjectPath(objectPath);
  const bucketName = file.bucket.name;
  const request = {
    bucket_name: bucketName,
    object_name: file.name,
    method,
    expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
  };
  const response = await fetch(`${SIDECAR}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`App Storage could not sign an object URL (${response.status}).`);
  }
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("signed_url" in body) ||
    typeof body.signed_url !== "string"
  ) {
    throw new Error("App Storage returned an invalid signed URL.");
  }
  return body.signed_url;
}

export async function requestPrivateUploadUrl(
  contentType: string,
): Promise<{ uploadUrl: string; objectPath: string }> {
  if (!["image/jpeg", "image/png"].includes(contentType)) {
    throw new Error("Photo uploads must be JPEG or PNG.");
  }
  const extension = contentType === "image/png" ? ".png" : ".jpg";
  const objectPath = `/objects/adpilot/uploads/${randomUUID()}${extension}`;
  if (storageDriver() === "filesystem") {
    filesystemRoot();
    const expiresAt = Math.floor(Date.now() / 1000) + MAX_CAPABILITY_TTL_SECONDS;
    const signature = signatureFor("upload", objectPath, contentType, expiresAt);
    return {
      uploadUrl: capabilityUrl("/api/adpilot/assets/upload", {
        objectPath,
        contentType,
        expiresAt: String(expiresAt),
        signature,
      }),
      objectPath,
    };
  }
  return {
    uploadUrl: await signUrl(objectPath, "PUT", 15 * 60),
    objectPath,
  };
}

export async function signedPrivateReadUrl(
  objectPath: string,
  ttlSeconds = 60 * 60,
): Promise<string> {
  if (storageDriver() === "filesystem") {
    filesystemPath(objectPath);
    if (
      !Number.isInteger(ttlSeconds) ||
      ttlSeconds < 1 ||
      ttlSeconds > MAX_CAPABILITY_TTL_SECONDS ||
      !/^\/objects\/adpilot\/media\/[a-f0-9]{32}\.jpg$/.test(objectPath)
    ) {
      throw new Error("Invalid private image read capability.");
    }
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = signatureFor("read", objectPath, "image/jpeg", expiresAt);
    return capabilityUrl("/api/adpilot/storage/private-image", {
      objectPath,
      expiresAt: String(expiresAt),
      signature,
    });
  }
  return signUrl(objectPath, "GET", ttlSeconds);
}

export async function readPrivateObject(objectPath: string): Promise<Buffer> {
  if (storageDriver() === "filesystem") {
    return readFile(filesystemPath(objectPath));
  }
  const [contents] = await fileForObjectPath(objectPath).download();
  return contents;
}

export async function savePrivateObject(
  objectPath: string,
  contents: Buffer,
  contentType: string,
): Promise<void> {
  if (storageDriver() === "filesystem") {
    const target = filesystemPath(objectPath);
    const directory = dirname(target);
    const temporary = `${target}.${randomUUID()}.tmp`;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, contents, { flag: "wx", mode: 0o600 });
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
    return;
  }
  await fileForObjectPath(objectPath).save(contents, {
    resumable: false,
    contentType,
    metadata: { cacheControl: "private, max-age=3600" },
  });
}

export async function deletePrivateObject(objectPath: string): Promise<void> {
  if (storageDriver() === "filesystem") {
    try {
      await unlink(filesystemPath(objectPath));
    } catch (error) {
      if (
        !error ||
        typeof error !== "object" ||
        !("code" in error) ||
        error.code !== "ENOENT"
      ) {
        throw error;
      }
    }
    return;
  }
  await fileForObjectPath(objectPath).delete({ ignoreNotFound: true });
}

export async function getPrivateObject(
  objectPath: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (storageDriver() === "filesystem") {
    const buffer = await readFile(filesystemPath(objectPath));
    const extension = extname(objectPath).toLowerCase();
    return {
      buffer,
      contentType: extension === ".png"
        ? "image/png"
        : extension === ".jpg" || extension === ".jpeg"
          ? "image/jpeg"
          : "application/octet-stream",
    };
  }
  const file = fileForObjectPath(objectPath);
  const [[buffer], [metadata]] = await Promise.all([
    file.download(),
    file.getMetadata(),
  ]);
  return {
    buffer,
    contentType: typeof metadata.contentType === "string"
      ? metadata.contentType
      : "application/octet-stream",
  };
}

export function createPrivateObjectPath(kind: string, fileName: string): string {
  if (!/^[a-z][a-z0-9-]{0,24}$/.test(kind) || !/^[a-f0-9]{32}\.jpg$/.test(fileName)) {
    throw new Error("Invalid media object identifier.");
  }
  return `/objects/adpilot/${kind}/${fileName}`;
}
