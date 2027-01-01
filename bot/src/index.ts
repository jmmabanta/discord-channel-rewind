import { loadRootEnv, runChannelCollection } from "@rewind/collector";
import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
  type ChatInputCommandInteraction,
  type GuildMemberRoleManager,
} from "discord.js";
import {
  buildGenerateRewindCommand,
  canInvokeGenerateRewind,
  ChannelRunLock,
  formatProgressMessage,
  loadBotConfig,
  type BotConfig,
} from "./command.js";

const runLock = new ChannelRunLock();

async function registerSlashCommands(applicationId: string, config: BotConfig): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordBotToken);
  const body = [buildGenerateRewindCommand().toJSON()];

  if (config.discordGuildId) {
    await rest.put(Routes.applicationGuildCommands(applicationId, config.discordGuildId), {
      body,
    });
    console.log(
      `Registered /generate-rewind command to guild ${config.discordGuildId} (instant propagation).`,
    );
  } else {
    await rest.put(Routes.applicationCommands(applicationId), { body });
    console.log("Registered /generate-rewind command globally (may take up to 1 hour to appear).");
  }
}

function extractRoleIds(interaction: ChatInputCommandInteraction): string[] {
  const member = interaction.member;
  if (!member) return [];
  if (Array.isArray(member.roles)) {
    return member.roles;
  }
  const manager = member.roles as GuildMemberRoleManager | undefined;
  if (manager && "cache" in manager) {
    return Array.from(manager.cache.keys());
  }
  return [];
}

async function handleGenerateRewind(
  interaction: ChatInputCommandInteraction,
  config: BotConfig,
): Promise<void> {
  if (!interaction.inGuild() || !interaction.channel) {
    await interaction.reply({
      content: "Please run `/generate-rewind` inside a server text channel.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const perms = interaction.memberPermissions;
  const auth = canInvokeGenerateRewind(
    {
      isAdmin: Boolean(perms?.has(PermissionFlagsBits.Administrator)),
      hasManageChannel: Boolean(perms?.has(PermissionFlagsBits.ManageChannels)),
      roleIds: extractRoleIds(interaction),
    },
    config,
  );
  if (!auth.allowed) {
    await interaction.reply({
      content: auth.reason ?? "You are not permitted to run `/generate-rewind`.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const channelId = interaction.channelId;
  const channelName =
    "name" in interaction.channel && typeof interaction.channel.name === "string"
      ? interaction.channel.name
      : channelId;

  if (!runLock.tryAcquire(channelId)) {
    await interaction.reply({
      content: `A Rewind generation is already running for **#${channelName}**. Please wait for it to finish.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const year = interaction.options.getInteger("year") ?? config.rewindYear;
  const refresh = interaction.options.getBoolean("refresh") ?? false;
  const includeThreads = interaction.options.getBoolean("include_threads") ?? config.includeThreads;
  const isPrivate = interaction.options.getBoolean("private") ?? config.defaultEphemeral;

  try {
    await interaction.deferReply({
      flags: isPrivate ? MessageFlags.Ephemeral : undefined,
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
      outputDir: config.outputDir,
      cacheDir: config.cacheDir,
      publicBaseUrl: config.publicBaseUrl,
      onProgress: (progress) => {
        const now = Date.now();
        if (progress.phase === "channel" || progress.phase === "threads") {
          if (now - lastUpdateMs < 4000) return;
        }
        lastUpdateMs = now;
        void interaction
          .editReply(formatProgressMessage(channelName, year, progress))
          .catch(() => {});
      },
    });

    const { snapshot, url, warnings } = result;
    const embed = new EmbedBuilder()
      .setTitle(`#${snapshot.channelName} — ${snapshot.year} Rewind`)
      .setDescription(`Open your unlisted Rewind:\n**${url}**`)
      .setColor(0x5865f2)
      .addFields(
        { name: "Messages", value: snapshot.stats.totalMessages.toLocaleString(), inline: true },
        { name: "Senders", value: snapshot.stats.uniqueSenders.toLocaleString(), inline: true },
        { name: "Reactions", value: snapshot.stats.totalReactions.toLocaleString(), inline: true },
      )
      .setFooter({
        text: "Video links stay fresh for ~24h — run /generate-rewind again anytime to refresh them quickly from cache.",
      });

    const warningNote = warnings.length > 0 ? `\n*Note: ${warnings[0]}*` : "";

    await interaction.editReply({
      content: `Rewind ready for **#${snapshot.channelName}**!${warningNote}`,
      embeds: [embed],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error during collection.";
    console.error(`[bot] /generate-rewind failed for #${channelName} (${channelId}):`, err);
    await interaction
      .editReply({
        content: `Could not generate Rewind for **#${channelName}**: ${message}`,
        embeds: [],
      })
      .catch(() => {});
  } finally {
    runLock.release(channelId);
  }
}

async function main(): Promise<void> {
  loadRootEnv();
  const config = loadBotConfig(process.env);

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`Discord Rewind Bot logged in as ${readyClient.user.tag}`);
    void registerSlashCommands(readyClient.application.id, config).catch((err) => {
      console.error("Failed to register slash commands:", err);
    });
  });

  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    if (interaction.commandName !== "generate-rewind") return;
    void handleGenerateRewind(interaction, config);
  });

  const shutdown = () => {
    console.log("Shutting down Discord Rewind Bot...");
    client.destroy();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await client.login(config.discordBotToken);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
