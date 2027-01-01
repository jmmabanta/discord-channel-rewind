import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRewindAssetsMiddleware } from "./rewindAssetsMiddleware";

const tempDirs: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const srv = servers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

async function startTestServer(publicDir: string): Promise<{ baseUrl: string }> {
  const middleware = createRewindAssetsMiddleware(publicDir);
  const server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/plain");
      res.end("NEXT_CALLED");
    });
  });
  servers.push(server);

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected ephemeral TCP port");
  }
  return { baseUrl: `http://127.0.0.1:${address.port}` };
}

describe("createRewindAssetsMiddleware", () => {
  it("serves newly written rewind assets directly from disk with no-cache and Range support", async () => {
    const publicDir = await mkdtemp(path.join(os.tmpdir(), "rewind-vite-public-"));
    tempDirs.push(publicDir);

    const { baseUrl } = await startTestServer(publicDir);

    // File does not exist yet -> 404 (must NOT fall through to SPA next())
    const missingRes = await fetch(`${baseUrl}/data/rewinds/tok/assets/avatars/u1.png`);
    expect(missingRes.status).toBe(404);

    // Write files AFTER server started (simulating live /generate-rewind refresh=true)
    const avatarsDir = path.join(publicDir, "data", "rewinds", "tok", "assets", "avatars");
    const mediaDir = path.join(publicDir, "data", "rewinds", "tok", "assets", "media");
    await mkdir(avatarsDir, { recursive: true });
    await mkdir(mediaDir, { recursive: true });

    await writeFile(path.join(avatarsDir, "u1.png"), Buffer.from([137, 80, 78, 71]));
    await writeFile(path.join(mediaDir, "clip.mp4"), Buffer.from("0123456789"));

    const avatarRes = await fetch(`${baseUrl}/data/rewinds/tok/assets/avatars/u1.png`);
    expect(avatarRes.status).toBe(200);
    expect(avatarRes.headers.get("content-type")).toBe("image/png");
    expect(avatarRes.headers.get("cache-control")).toBe("no-cache");
    expect(Buffer.from(await avatarRes.arrayBuffer())).toEqual(Buffer.from([137, 80, 78, 71]));

    // Valid byte range request for video/gifv
    const rangeRes = await fetch(`${baseUrl}/data/rewinds/tok/assets/media/clip.mp4`, {
      headers: { Range: "bytes=2-5" },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-type")).toBe("video/mp4");
    expect(rangeRes.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await rangeRes.text()).toBe("2345");

    // Invalid byte range request
    const badRangeRes = await fetch(`${baseUrl}/data/rewinds/tok/assets/media/clip.mp4`, {
      headers: { Range: "bytes=99-120" },
    });
    expect(badRangeRes.status).toBe(416);
    expect(badRangeRes.headers.get("content-range")).toBe("bytes */10");
  });

  it("delegates non-rewind URLs to next() and blocks path traversal", async () => {
    const publicDir = await mkdtemp(path.join(os.tmpdir(), "rewind-vite-public-"));
    tempDirs.push(publicDir);

    const { baseUrl } = await startTestServer(publicDir);

    const otherRes = await fetch(`${baseUrl}/index.html`);
    expect(otherRes.status).toBe(200);
    expect(await otherRes.text()).toBe("NEXT_CALLED");

    const traversalRes = await fetch(`${baseUrl}/data/rewinds/..%2F..%2Fsecret.txt`);
    expect(traversalRes.status).toBe(403);
  });
});
