import {
  loadConfig,
  loadRootEnv,
  runChannelCollection,
  verifyBotAccess,
  writeSampleSnapshot,
} from "./lib.js";

async function main(): Promise<void> {
  loadRootEnv();
  const config = loadConfig(process.argv.slice(2), process.env);

  if (config.sampleMode) {
    const result = await writeSampleSnapshot({
      outputDir: config.outputDir,
      rewindYear: config.rewindYear,
      rewindTimezone: config.rewindTimezone,
      publicBaseUrl: config.publicBaseUrl,
    });
    console.log(`Wrote sample Rewind snapshot to ${result.snapshotFile}`);
    console.log(`Open sample Rewind at: ${result.url}`);
    return;
  }

  if (config.checkMode) {
    console.log(`Checking Discord Bot access for channel ${config.discordChannelId}...`);
    const report = await verifyBotAccess({
      discordBotToken: config.discordBotToken,
      discordChannelId: config.discordChannelId,
      includeThreads: config.includeThreads,
    });

    console.log(`Bot: ${report.botTag}`);
    if (report.channelName) {
      console.log(`Channel: #${report.channelName} (${report.channelId})`);
    }
    console.log(`Read Message History: ${report.canReadHistory ? "OK" : "FAILED"}`);
    if (report.publicThreadsOk !== undefined) {
      console.log(`Public Archived Threads: ${report.publicThreadsOk ? "OK" : "WARNING"}`);
    }
    if (report.privateThreadsOk !== undefined) {
      console.log(
        `Private Archived Threads: ${report.privateThreadsOk ? "OK" : "SKIPPED (optional)"}`,
      );
    }

    for (const warning of report.warnings) {
      console.warn(`Warning: ${warning}`);
    }
    for (const error of report.errors) {
      console.error(`Error: ${error}`);
    }

    if (!report.ok) {
      process.exitCode = 1;
      return;
    }

    if (report.messageContentIntentWarning) {
      console.warn("Preflight finished with Message Content Intent warning.");
    } else {
      console.log("Preflight check passed! Ready to collect real channel data.");
    }
    return;
  }

  let lastLogMs = 0;
  const result = await runChannelCollection({
    discordBotToken: config.discordBotToken || undefined,
    channelId: config.discordChannelId,
    year: config.rewindYear,
    timezone: config.rewindTimezone,
    includeThreads: config.includeThreads,
    refresh: config.refresh,
    fromCache: config.fromCache,
    mediaMaxBytes: config.mediaMaxBytes,
    outputDir: config.outputDir,
    cacheDir: config.cacheDir,
    publicBaseUrl: config.publicBaseUrl,
    onProgress: (progress) => {
      const now = Date.now();
      if (progress.phase === "channel" || progress.phase === "threads") {
        if (now - lastLogMs < 1500) return;
        lastLogMs = now;
        const threadSuffix =
          progress.phase === "threads"
            ? ` (thread ${progress.threadsDone}/${progress.threadsTotal}${progress.currentThreadName ? `: ${progress.currentThreadName}` : ""})`
            : "";
        console.log(
          `[${progress.phase}] Fetched ${progress.fetchedMessages.toLocaleString()} messages across ${progress.pages} page(s)${threadSuffix}...`,
        );
      } else {
        console.log(
          `[${progress.phase}] Processing ${progress.fetchedMessages.toLocaleString()} messages...`,
        );
      }
    },
  });

  for (const warning of result.warnings) {
    console.warn(`Warning: ${warning}`);
  }

  console.log(
    `Wrote Rewind snapshot for #${result.snapshot.channelName} (${result.snapshot.year}) to ${result.snapshotFile}`,
  );
  console.log(
    `Stats: ${result.snapshot.stats.totalMessages.toLocaleString()} messages, ${result.snapshot.stats.uniqueSenders.toLocaleString()} senders, ${result.snapshot.stats.totalReactions.toLocaleString()} reactions`,
  );
  console.log(`Unlisted Rewind URL: ${result.url}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
