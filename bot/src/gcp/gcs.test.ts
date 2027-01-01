import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireGcsChannelLock,
  packChannelCacheBundle,
  publishSnapshotToGcs,
  releaseGcsChannelLock,
  unpackChannelCacheBundle,
} from "./gcs.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "rewind-gcs-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

function createMockGcsFetch() {
  const store = new Map<string, { body: Buffer; cacheControl?: string }>();

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const url = new URL(urlStr);
    const method = init?.method ?? "GET";

    // Upload
    if (method === "POST" && url.pathname.startsWith("/upload/storage/v1/b/")) {
      const ifGen = url.searchParams.get("ifGenerationMatch");
      let name = url.searchParams.get("name") ?? "";
      let cacheControl: string | undefined;
      const rawBody =
        init?.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : Buffer.from(String(init?.body ?? ""));

      if (url.searchParams.get("uploadType") === "multipart") {
        const text = rawBody.toString("utf8");
        const metaMatch = /\{"name":"([^"]+)"[^}]*\}/.exec(text);
        if (metaMatch?.[0]) {
          const meta = JSON.parse(metaMatch[0]) as { name: string; cacheControl?: string };
          name = meta.name;
          cacheControl = meta.cacheControl;
        }
      }

      if (ifGen === "0" && store.has(name)) {
        return new Response("Precondition Failed", { status: 412 });
      }
      store.set(name, { body: rawBody, cacheControl });
      return new Response(JSON.stringify({ name }), { status: 200 });
    }

    // List
    if (method === "GET" && url.pathname.endsWith("/o")) {
      const prefix = url.searchParams.get("prefix") ?? "";
      const items = Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return new Response(JSON.stringify({ items }), { status: 200 });
    }

    // Download / Delete single object
    const objMatch = /\/storage\/v1\/b\/[^/]+\/o\/(.+)$/.exec(url.pathname);
    if (objMatch?.[1]) {
      const name = decodeURIComponent(objMatch[1]);
      if (method === "DELETE") {
        store.delete(name);
        return new Response(null, { status: 204 });
      }
      const entry = store.get(name);
      if (!entry) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(new Uint8Array(entry.body), { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;

  return { store, fetchImpl, getAccessToken: async () => "test-token" };
}

describe("GCS helpers", () => {
  it("acquires atomic channel locks, rejects active locks, and recovers stale locks", async () => {
    const mock = createMockGcsFetch();
    const t0 = 1_700_000_000_000;

    expect(
      await acquireGcsChannelLock("cache-bkt", "ch-1", 60_000, {
        fetchImpl: mock.fetchImpl,
        getAccessToken: mock.getAccessToken,
        nowMs: t0,
      }),
    ).toBe(true);

    // Active lock blocks concurrent run
    expect(
      await acquireGcsChannelLock("cache-bkt", "ch-1", 60_000, {
        fetchImpl: mock.fetchImpl,
        getAccessToken: mock.getAccessToken,
        nowMs: t0 + 10_000,
      }),
    ).toBe(false);

    // Expired lock is cleared and re-acquired
    expect(
      await acquireGcsChannelLock("cache-bkt", "ch-1", 60_000, {
        fetchImpl: mock.fetchImpl,
        getAccessToken: mock.getAccessToken,
        nowMs: t0 + 120_000,
      }),
    ).toBe(true);

    await releaseGcsChannelLock("cache-bkt", "ch-1", {
      fetchImpl: mock.fetchImpl,
      getAccessToken: mock.getAccessToken,
    });
    expect(mock.store.has("locks/ch-1.json")).toBe(false);
  });

  it("round-trips gzipped channel cache bundles", async () => {
    const srcDir = await makeTempDir();
    const dstDir = await makeTempDir();

    await mkdir(path.join(srcDir, "threads"), { recursive: true });
    await writeFile(path.join(srcDir, "meta.json"), '{"version":1}', "utf8");
    await writeFile(path.join(srcDir, "main.ndjson"), '{"id":"1"}\n', "utf8");
    await writeFile(path.join(srcDir, "threads", "th1.ndjson"), '{"id":"2"}\n', "utf8");

    const gz = await packChannelCacheBundle(srcDir);
    await unpackChannelCacheBundle(dstDir, gz);

    expect(await readFile(path.join(dstDir, "meta.json"), "utf8")).toBe('{"version":1}');
    expect(await readFile(path.join(dstDir, "main.ndjson"), "utf8")).toBe('{"id":"1"}\n');
    expect(await readFile(path.join(dstDir, "threads", "th1.ndjson"), "utf8")).toBe('{"id":"2"}\n');
  });

  it("publishes snapshot assets with immutable cache, deletes stale assets, and uploads no-cache rewind.json", async () => {
    const snapDir = await makeTempDir();
    await mkdir(path.join(snapDir, "assets", "media"), { recursive: true });
    await writeFile(path.join(snapDir, "assets", "media", "pic.jpg"), Buffer.from("jpg-bytes"));
    await writeFile(path.join(snapDir, "rewind.json"), '{"version":1}', "utf8");

    const mock = createMockGcsFetch();
    mock.store.set("rewinds/tok1/assets/media/stale.jpg", { body: Buffer.from("old") });

    await publishSnapshotToGcs({
      bucket: "pub-bkt",
      token: "tok1",
      snapshotDir: snapDir,
      clientOpts: { fetchImpl: mock.fetchImpl, getAccessToken: mock.getAccessToken },
    });

    expect(mock.store.has("rewinds/tok1/assets/media/stale.jpg")).toBe(false);
    expect(mock.store.get("rewinds/tok1/assets/media/pic.jpg")?.cacheControl).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(mock.store.get("rewinds/tok1/rewind.json")?.cacheControl).toBe("no-cache, max-age=0");
  });
});
