import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

const REWINDS_URL_PREFIX = "/data/rewinds/";

const MIME_BY_EXT: Record<string, string> = {
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function parseByteRange(
  rangeHeader: string,
  fileSize: number,
): { start: number; end: number } | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return "invalid";

  const startStr = match[1] ?? "";
  const endStr = match[2] ?? "";
  if (!startStr && !endStr) return "invalid";

  let start: number;
  let end: number;

  if (!startStr) {
    const suffixLength = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return "invalid";
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr ? Number.parseInt(endStr, 10) : fileSize - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= fileSize
  ) {
    return "invalid";
  }

  return { start, end: Math.min(end, fileSize - 1) };
}

export type ConnectMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) => void;

export function createRewindAssetsMiddleware(publicDir: string): ConnectMiddleware {
  const resolvedPublicDir = path.resolve(publicDir);
  const rewindsRootDir = path.resolve(resolvedPublicDir, "data", "rewinds");
  const rewindsRootPrefix = `${rewindsRootDir}${path.sep}`;

  return (req, res, next) => {
    const method = req.method?.toUpperCase() ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      next();
      return;
    }

    const rawUrl = req.url ?? "";
    const queryIdx = rawUrl.indexOf("?");
    const rawPathname = queryIdx >= 0 ? rawUrl.slice(0, queryIdx) : rawUrl;
    if (!rawPathname.startsWith(REWINDS_URL_PREFIX)) {
      next();
      return;
    }

    let decodedPathname: string;
    try {
      decodedPathname = decodeURIComponent(rawPathname);
    } catch {
      res.statusCode = 400;
      res.end("Bad Request");
      return;
    }

    const relativePath = decodedPathname.replace(/^\/+/, "");
    const resolvedFilePath = path.resolve(resolvedPublicDir, relativePath);
    if (!resolvedFilePath.startsWith(rewindsRootPrefix)) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }

    void stat(resolvedFilePath)
      .then((fileStat) => {
        if (!fileStat.isFile()) {
          res.statusCode = 404;
          res.end("Not Found");
          return;
        }

        const contentType = getContentType(resolvedFilePath);
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Accept-Ranges", "bytes");

        const rangeHeader = req.headers.range;
        if (typeof rangeHeader === "string" && fileStat.size > 0) {
          const parsed = parseByteRange(rangeHeader, fileStat.size);
          if (parsed === "invalid") {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${fileStat.size}`);
            res.end();
            return;
          }

          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${parsed.start}-${parsed.end}/${fileStat.size}`);
          res.setHeader("Content-Length", String(parsed.end - parsed.start + 1));

          if (method === "HEAD") {
            res.end();
            return;
          }

          const stream = createReadStream(resolvedFilePath, {
            start: parsed.start,
            end: parsed.end,
          });
          stream.on("error", () => {
            if (!res.headersSent) {
              res.statusCode = 500;
            }
            res.end();
          });
          stream.pipe(res);
          return;
        }

        res.statusCode = 200;
        res.setHeader("Content-Length", String(fileStat.size));

        if (method === "HEAD") {
          res.end();
          return;
        }

        const stream = createReadStream(resolvedFilePath);
        stream.on("error", () => {
          if (!res.headersSent) {
            res.statusCode = 500;
          }
          res.end();
        });
        stream.pipe(res);
      })
      .catch(() => {
        res.statusCode = 404;
        res.end("Not Found");
      });
  };
}
