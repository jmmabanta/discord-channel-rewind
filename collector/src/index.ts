import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildRewindSnapshot } from "@rewind/core";
import { loadConfig } from "./config.js";
import { createSampleMessages } from "./sample.js";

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
