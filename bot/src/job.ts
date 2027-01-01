import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runChannelCollection } from "@rewind/collector";
import { formatProgressMessage, loadBotConfig } from "./config.js";
import {
  publishSnapshotToGcs,
  pullChannelCacheFromGcs,
  pushChannelCacheToGcs,
  releaseGcsChannelLock,
} from "./gcp/gcs.js";

async function patchOriginalInteractionResponse(
  applicationId: string,
  interactionToken: string,
  body: Record<string, unknown>,
): Promise<void> {
  const url = `https://discord.com/api/v10/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}/messages/@original`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.warn(`[job] Discord webhook PATCH failed (${res.status}): ${text}`);
  }
}

async function main(): Promise<void> {
  const config = loadBotConfig(process.env, { requireBotToken: true });
  const applicationId = process.env.JOB_APPLICATION_ID?.trim() ?? "";
  const interactionToken = process.env.JOB_INTERACTION_TOKEN?.trim() ?? "";
  const channelId = process.env.JOB_CHANNEL_ID?.trim() ?? "";
  const channelName = process.env.JOB_CHANNEL_NAME?.trim() || channelId;
  const year = Number.parseInt(process.env.JOB_YEAR ?? String(config.rewindYear), 10);
  const refresh = (process.env.JOB_REFRESH ?? "false").toLowerCase() === "true";
  const includeThreads =
    (process.env.JOB_INCLUDE_THREADS ?? String(config.includeThreads)).toLowerCase() !== "false";

  const gcsCacheBucket = process.env.GCS_CACHE_BUCKET?.trim() ?? "";
  const gcsPublicBucket = process.env.GCS_PUBLIC_BUCKET?.trim() ?? "";

  if (!applicationId || !interactionToken || !channelId) {
    throw new Error("Missing JOB_APPLICATION_ID, JOB_INTERACTION_TOKEN, or JOB_CHANNEL_ID.");
  }
  if (!gcsCacheBucket || !gcsPublicBucket) {
    throw new Error("Missing GCS_CACHE_BUCKET or GCS_PUBLIC_BUCKET.");
  }

  const workDir = await mkdtemp(path.join(tmpdir(), "rewind-job-"));
  const cacheDir = path.join(workDir, ".cache");
  const outputDir = path.join(workDir, "out");
  const publicDataBaseUrl = `https://storage.googleapis.com/${gcsPublicBucket}`;

  try {
    await pullChannelCacheFromGcs({
      bucket: gcsCacheBucket,
      cacheDir,
      channelId,
      year,
    });

    let lastUpdateMs = 0;
    const result = await runChannelCollection({
      discordBotToken: config.discordBotToken,
      channelId,
      year,
      timezone: config.rewindTimezone,
      includeThreads,
      refresh,
      mediaMaxBytes: config.mediaMaxBytes,
      outputDir,
      cacheDir,
      publicBaseUrl: config.publicBaseUrl,
      publicDataBaseUrl,
      baseDir: workDir,
      onProgress: (progress) => {
        const now = Date.now();
        if (progress.phase === "channel" || progress.phase === "threads") {
          if (now - lastUpdateMs < 4000) return;
        }
        lastUpdateMs = now;
        void patchOriginalInteractionResponse(applicationId, interactionToken, {
          content: formatProgressMessage(channelName, year, progress),
        });
      },
    });

    await pushChannelCacheToGcs({
      bucket: gcsCacheBucket,
      cacheDir,
      channelId,
      year,
    });

    await publishSnapshotToGcs({
      bucket: gcsPublicBucket,
      token: result.token,
      snapshotDir: result.snapshotDir,
    });

    const { snapshot, url, warnings } = result;
    const warningNote = warnings.length > 0 ? `\n*Note: ${warnings[0]}*` : "";

    await patchOriginalInteractionResponse(applicationId, interactionToken, {
      content: `Rewind ready for **#${snapshot.channelName}**!${warningNote}`,
      embeds: [
        {
          title: `#${snapshot.channelName} — ${snapshot.year} Rewind`,
          description: `Open your unlisted Rewind:\n**${url}**`,
          color: 0x5865f2,
          fields: [
            {
              name: "Messages",
              value: snapshot.stats.totalMessages.toLocaleString(),
              inline: true,
            },
            {
              name: "Senders",
              value: snapshot.stats.uniqueSenders.toLocaleString(),
              inline: true,
            },
            {
              name: "Reactions",
              value: snapshot.stats.totalReactions.toLocaleString(),
              inline: true,
            },
          ],
          footer: {
            text: "Video links stay fresh for ~24h — run /generate-rewind again anytime to refresh them quickly from cache.",
          },
        },
      ],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error during collection.";
    console.error(`[job] /generate-rewind failed for channel ${channelId}:`, err);
    const channelLabel = process.env.JOB_CHANNEL_NAME?.trim() ? ` for **#${channelName}**` : "";
    await patchOriginalInteractionResponse(applicationId, interactionToken, {
      content: `Could not generate Rewind${channelLabel}: ${message}`,
      embeds: [],
    }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await releaseGcsChannelLock(gcsCacheBucket, channelId).catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
