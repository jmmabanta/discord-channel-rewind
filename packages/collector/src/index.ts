import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildRewindSnapshot, type RewindMessage } from "@rewind/core";
import { loadConfig } from "./config.js";

function createSampleMessages(year: number): RewindMessage[] {
  return [
    {
      id: "1001",
      authorId: "user-1",
      authorName: "Alex",
      authorIsBot: false,
      content: "We finally shipped the new release without breaking prod!",
      timestamp: `${year}-03-14T18:30:00.000Z`,
      reactionCount: 14,
      mediaType: "text",
      mediaItems: [],
      jumpUrl: "https://discord.com/channels/0/0/1001",
    },
    {
      id: "1002",
      authorId: "user-2",
      authorName: "Sam",
      authorIsBot: false,
      content: "Sunset from the hike",
      timestamp: `${year}-07-22T01:15:00.000Z`,
      reactionCount: 19,
      mediaType: "picture",
      mediaItems: [{ url: "https://example.invalid/sunset.jpg", filename: "sunset.jpg" }],
      jumpUrl: "https://discord.com/channels/0/0/1002",
    },
    {
      id: "1003",
      authorId: "user-1",
      authorName: "Alex",
      authorIsBot: false,
      content: "Quick demo clip",
      timestamp: `${year}-10-05T15:00:00.000Z`,
      reactionCount: 9,
      mediaType: "video",
      mediaItems: [{ url: "https://example.invalid/demo.mp4", filename: "demo.mp4" }],
      jumpUrl: "https://discord.com/channels/0/0/1003",
    },
    {
      id: "1004",
      authorId: "user-3",
      authorName: "Jordan",
      authorIsBot: false,
      content: "Happy new year everyone!",
      timestamp: `${year}-01-01T00:05:00.000Z`,
      reactionCount: 0,
      mediaType: "text",
      mediaItems: [],
      jumpUrl: "https://discord.com/channels/0/0/1004",
    },
  ];
}

async function main(): Promise<void> {
  const config = loadConfig(process.argv.slice(2), process.env);

  if (config.sampleMode) {
    const snapshot = buildRewindSnapshot(createSampleMessages(config.rewindYear), {
      year: config.rewindYear,
      timezone: config.rewindTimezone,
      channelName: "sample-channel",
    });

    const baseDir = process.env.INIT_CWD ?? process.cwd();
    const outDir = path.resolve(baseDir, config.outputDir);
    await mkdir(outDir, { recursive: true });
    const outFile = path.join(outDir, "rewind.json");
    await writeFile(outFile, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    console.log(`Wrote sample Rewind snapshot to ${outFile}`);
    return;
  }

  console.log(
    `Collector config validated for channel ${config.discordChannelId} (${config.rewindYear}, ${config.rewindTimezone}). ` +
      `Live Discord REST pagination and media download will be implemented in the next milestone.`,
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
