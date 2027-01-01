import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadBotConfig } from "./config.js";
import { triggerCloudRunJob } from "./gcp/cloudRunJobs.js";
import { acquireGcsChannelLock, releaseGcsChannelLock } from "./gcp/gcs.js";
import {
  handleDiscordInteraction,
  verifyDiscordSignature,
  type DiscordInteractionPayload,
} from "./interactions.js";

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function main(): void {
  const config = loadBotConfig(process.env, { requireBotToken: false });
  const publicKey = process.env.DISCORD_PUBLIC_KEY?.trim() ?? "";
  const gcpProjectId = process.env.GCP_PROJECT_ID?.trim() ?? "";
  const gcpRegion = process.env.GCP_REGION?.trim() || "us-central1";
  const cloudRunJobName = process.env.CLOUD_RUN_JOB_NAME?.trim() || "rewind-collector-job";
  const gcsCacheBucket = process.env.GCS_CACHE_BUCKET?.trim() ?? "";
  const port = Number.parseInt(process.env.PORT ?? "8080", 10);

  const server = createServer(async (req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("ok");
      return;
    }

    if (req.method !== "POST" || urlPath !== "/interactions") {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    if (!publicKey) {
      sendJson(res, 500, { error: "DISCORD_PUBLIC_KEY is not configured" });
      return;
    }

    let rawBody: Buffer;
    try {
      rawBody = await readRawBody(req);
    } catch {
      sendJson(res, 413, { error: "Payload too large" });
      return;
    }

    const signature = String(req.headers["x-signature-ed25519"] ?? "");
    const timestamp = String(req.headers["x-signature-timestamp"] ?? "");

    if (!verifyDiscordSignature(publicKey, signature, timestamp, rawBody)) {
      res.writeHead(401, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("invalid request signature");
      return;
    }

    let payload: DiscordInteractionPayload;
    try {
      payload = JSON.parse(rawBody.toString("utf8")) as DiscordInteractionPayload;
    } catch {
      sendJson(res, 400, { error: "Invalid JSON payload" });
      return;
    }

    try {
      const result = await handleDiscordInteraction(payload, {
        config,
        acquireLock: async (channelId) => {
          if (!gcsCacheBucket) {
            return true;
          }
          return acquireGcsChannelLock(gcsCacheBucket, channelId);
        },
        releaseLock: async (channelId) => {
          if (!gcsCacheBucket) return;
          await releaseGcsChannelLock(gcsCacheBucket, channelId);
        },
        triggerJob: async (params) => {
          if (!gcpProjectId) {
            throw new Error("GCP_PROJECT_ID is not configured on this server.");
          }
          await triggerCloudRunJob({
            projectId: gcpProjectId,
            region: gcpRegion,
            jobName: cloudRunJobName,
            envOverrides: {
              JOB_APPLICATION_ID: params.applicationId,
              JOB_INTERACTION_TOKEN: params.interactionToken,
              JOB_CHANNEL_ID: params.channelId,
              ...(params.channelName ? { JOB_CHANNEL_NAME: params.channelName } : {}),
              JOB_GUILD_ID: params.guildId,
              JOB_YEAR: String(params.year),
              JOB_REFRESH: String(params.refresh),
              JOB_INCLUDE_THREADS: String(params.includeThreads),
              JOB_IS_PRIVATE: String(params.isPrivate),
            },
          });
        },
      });
      sendJson(res, result.status, result.body);
    } catch (err) {
      console.error("[http] Interaction handler error:", err);
      sendJson(res, 500, { error: "Internal server error" });
    }
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`Discord HTTP Interactions server listening on http://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
