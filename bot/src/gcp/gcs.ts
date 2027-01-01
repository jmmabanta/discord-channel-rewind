import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { getGcpAccessToken } from "./auth.js";

export interface GcsClientOptions {
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string>;
}

export interface GcsUploadOptions extends GcsClientOptions {
  contentType?: string;
  cacheControl?: string;
  ifGenerationMatch?: string;
}

export async function downloadGcsObject(
  bucket: string,
  objectName: string,
  opts: GcsClientOptions = {},
): Promise<Buffer | null> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const token = await (opts.getAccessToken ?? (() => getGcpAccessToken(fetchImpl)))();
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media`;

  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `GCS download failed for gs://${bucket}/${objectName} (${res.status}): ${text}`,
    );
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function uploadGcsObject(
  bucket: string,
  objectName: string,
  body: Buffer | string,
  opts: GcsUploadOptions = {},
): Promise<{ ok: boolean; status: number }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const token = await (opts.getAccessToken ?? (() => getGcpAccessToken(fetchImpl)))();
  const contentType = opts.contentType ?? "application/octet-stream";
  const bodyBuf = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  const genParam =
    opts.ifGenerationMatch !== undefined
      ? `&ifGenerationMatch=${encodeURIComponent(opts.ifGenerationMatch)}`
      : "";

  let res: Response;
  if (opts.cacheControl) {
    const boundary = `rewind_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const metadataJson = JSON.stringify({
      name: objectName,
      contentType,
      cacheControl: opts.cacheControl,
    });
    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
      "utf8",
    );
    const closing = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
    const multipartBody = Buffer.concat([part1, bodyBuf, closing]);
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart${genParam}`;
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(multipartBody),
    });
  } else {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectName)}${genParam}`;
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": contentType,
      },
      body: new Uint8Array(bodyBuf),
    });
  }

  if (res.status === 412) {
    return { ok: false, status: 412 };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GCS upload failed for gs://${bucket}/${objectName} (${res.status}): ${text}`);
  }
  return { ok: true, status: res.status };
}

export async function deleteGcsObject(
  bucket: string,
  objectName: string,
  opts: GcsClientOptions = {},
): Promise<void> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const token = await (opts.getAccessToken ?? (() => getGcpAccessToken(fetchImpl)))();
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}`;
  const res = await fetchImpl(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404 || res.ok) {
    return;
  }
  const text = await res.text().catch(() => "");
  throw new Error(`GCS delete failed for gs://${bucket}/${objectName} (${res.status}): ${text}`);
}

export async function listGcsObjects(
  bucket: string,
  prefix: string,
  opts: GcsClientOptions = {},
): Promise<string[]> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const token = await (opts.getAccessToken ?? (() => getGcpAccessToken(fetchImpl)))();
  const names: string[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 50; page += 1) {
    const query = new URLSearchParams({ prefix });
    if (pageToken) {
      query.set("pageToken", pageToken);
    }
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o?${query.toString()}`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`GCS list failed for gs://${bucket}/${prefix} (${res.status}): ${text}`);
    }
    const data = (await res.json()) as {
      items?: Array<{ name?: string }>;
      nextPageToken?: string;
    };
    for (const item of data.items ?? []) {
      if (item.name) {
        names.push(item.name);
      }
    }
    if (!data.nextPageToken) {
      break;
    }
    pageToken = data.nextPageToken;
  }

  return names;
}

interface LockPayload {
  channelId: string;
  createdAt: number;
  expiresAt: number;
}

export async function acquireGcsChannelLock(
  bucket: string,
  channelId: string,
  ttlMs = 15 * 60_000,
  opts: GcsClientOptions & { nowMs?: number } = {},
): Promise<boolean> {
  const lockObject = `locks/${channelId}.json`;
  const now = opts.nowMs ?? Date.now();
  const payload: LockPayload = {
    channelId,
    createdAt: now,
    expiresAt: now + ttlMs,
  };
  const body = JSON.stringify(payload);

  const firstAttempt = await uploadGcsObject(bucket, lockObject, body, {
    ...opts,
    contentType: "application/json",
    ifGenerationMatch: "0",
  });
  if (firstAttempt.ok) {
    return true;
  }

  // Lock exists (412) — check if it is stale
  const existingBuf = await downloadGcsObject(bucket, lockObject, opts);
  if (existingBuf) {
    try {
      const existing = JSON.parse(existingBuf.toString("utf8")) as Partial<LockPayload>;
      if (typeof existing.expiresAt === "number" && existing.expiresAt > now) {
        return false;
      }
    } catch {
      // Corrupt lock file — treat as stale
    }
  }

  await deleteGcsObject(bucket, lockObject, opts);
  const retry = await uploadGcsObject(bucket, lockObject, body, {
    ...opts,
    contentType: "application/json",
    ifGenerationMatch: "0",
  });
  return retry.ok;
}

export async function releaseGcsChannelLock(
  bucket: string,
  channelId: string,
  opts: GcsClientOptions = {},
): Promise<void> {
  await deleteGcsObject(bucket, `locks/${channelId}.json`, opts);
}

interface CacheBundle {
  version: 1;
  meta?: string;
  main?: string;
  threads: Record<string, string>;
}

async function readTextIfExists(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return undefined;
  }
}

export async function packChannelCacheBundle(cacheChannelDir: string): Promise<Buffer> {
  const bundle: CacheBundle = {
    version: 1,
    meta: await readTextIfExists(path.join(cacheChannelDir, "meta.json")),
    main: await readTextIfExists(path.join(cacheChannelDir, "main.ndjson")),
    threads: {},
  };

  const threadsDir = path.join(cacheChannelDir, "threads");
  try {
    const entries = await readdir(threadsDir);
    for (const entry of entries) {
      if (entry.endsWith(".ndjson")) {
        const content = await readTextIfExists(path.join(threadsDir, entry));
        if (content !== undefined) {
          bundle.threads[entry] = content;
        }
      }
    }
  } catch {
    // No threads directory
  }

  return gzipSync(Buffer.from(JSON.stringify(bundle), "utf8"));
}

export async function unpackChannelCacheBundle(
  cacheChannelDir: string,
  gzBuffer: Buffer,
): Promise<void> {
  const parsed = JSON.parse(gunzipSync(gzBuffer).toString("utf8")) as CacheBundle;
  if (!parsed || parsed.version !== 1) {
    return;
  }
  await mkdir(cacheChannelDir, { recursive: true });
  if (parsed.meta !== undefined) {
    await writeFile(path.join(cacheChannelDir, "meta.json"), parsed.meta, "utf8");
  }
  if (parsed.main !== undefined) {
    await writeFile(path.join(cacheChannelDir, "main.ndjson"), parsed.main, "utf8");
  }
  const threadEntries = Object.entries(parsed.threads ?? {});
  if (threadEntries.length > 0) {
    const threadsDir = path.join(cacheChannelDir, "threads");
    await mkdir(threadsDir, { recursive: true });
    for (const [filename, content] of threadEntries) {
      if (/^[A-Za-z0-9_.-]+\.ndjson$/.test(filename)) {
        await writeFile(path.join(threadsDir, filename), content, "utf8");
      }
    }
  }
}

export async function pullChannelCacheFromGcs(options: {
  bucket: string;
  cacheDir: string;
  channelId: string;
  year: number;
  clientOpts?: GcsClientOptions;
}): Promise<void> {
  const { bucket, cacheDir, channelId, year, clientOpts } = options;
  await mkdir(cacheDir, { recursive: true });

  const tokensBuf = await downloadGcsObject(bucket, "tokens.json", clientOpts);
  if (tokensBuf) {
    await writeFile(path.join(cacheDir, "tokens.json"), tokensBuf);
  }

  const bundleBuf = await downloadGcsObject(
    bucket,
    `channels/${channelId}-${year}.bundle.json.gz`,
    clientOpts,
  );
  if (bundleBuf) {
    const channelDir = path.join(cacheDir, "channels", `${channelId}-${year}`);
    await unpackChannelCacheBundle(channelDir, bundleBuf);
  }
}

export async function pushChannelCacheToGcs(options: {
  bucket: string;
  cacheDir: string;
  channelId: string;
  year: number;
  clientOpts?: GcsClientOptions;
}): Promise<void> {
  const { bucket, cacheDir, channelId, year, clientOpts } = options;

  const tokensText = await readTextIfExists(path.join(cacheDir, "tokens.json"));
  if (tokensText !== undefined) {
    await uploadGcsObject(bucket, "tokens.json", tokensText, {
      ...clientOpts,
      contentType: "application/json; charset=utf-8",
    });
  }

  const channelDir = path.join(cacheDir, "channels", `${channelId}-${year}`);
  const bundleGz = await packChannelCacheBundle(channelDir);
  await uploadGcsObject(bucket, `channels/${channelId}-${year}.bundle.json.gz`, bundleGz, {
    ...clientOpts,
    contentType: "application/gzip",
  });
}

export function inferMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".json":
      return "application/json; charset=utf-8";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".avif":
      return "image/avif";
    case ".mp4":
      return "video/mp4";
    case ".webm":
      return "video/webm";
    default:
      return "application/octet-stream";
  }
}

async function collectFilesRecursive(dir: string, baseDir = dir): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFilesRecursive(full, baseDir)));
    } else if (entry.isFile()) {
      files.push(path.relative(baseDir, full).split(path.sep).join("/"));
    }
  }
  return files;
}

export async function publishSnapshotToGcs(options: {
  bucket: string;
  token: string;
  snapshotDir: string;
  clientOpts?: GcsClientOptions;
}): Promise<void> {
  const { bucket, token, snapshotDir, clientOpts } = options;
  const assetsDir = path.join(snapshotDir, "assets");
  const assetPrefix = `rewinds/${token}/assets/`;

  const localRelFiles = await collectFilesRecursive(assetsDir);
  const uploadedKeys = new Set<string>();

  for (const relPath of localRelFiles) {
    const objectName = `${assetPrefix}${relPath}`;
    const fullPath = path.join(assetsDir, relPath);
    const data = await readFile(fullPath);
    await uploadGcsObject(bucket, objectName, data, {
      ...clientOpts,
      contentType: inferMimeType(fullPath),
      cacheControl: "public, max-age=31536000, immutable",
    });
    uploadedKeys.add(objectName);
  }

  // Delete stale assets from prior runs under this token
  const existingKeys = await listGcsObjects(bucket, assetPrefix, clientOpts);
  for (const key of existingKeys) {
    if (!uploadedKeys.has(key)) {
      await deleteGcsObject(bucket, key, clientOpts);
    }
  }

  // Upload rewind.json last with no-cache so updated snapshots take effect immediately
  const rewindJson = await readFile(path.join(snapshotDir, "rewind.json"));
  await uploadGcsObject(bucket, `rewinds/${token}/rewind.json`, rewindJson, {
    ...clientOpts,
    contentType: "application/json; charset=utf-8",
    cacheControl: "no-cache, max-age=0",
  });
}
