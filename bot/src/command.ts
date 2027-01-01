import { ChannelType, SlashCommandBuilder } from "discord.js";

export * from "./config.js";

export function buildGenerateRewindCommand() {
  return new SlashCommandBuilder()
    .setName("generate-rewind")
    .setDescription(
      "Generate an unlisted Channel Rewind link for a channel (defaults to this channel)",
    )
    .addChannelOption((opt) =>
      opt
        .setName("channel")
        .setDescription("Target text channel to summarize (defaults to this channel)")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false),
    )
    .addIntegerOption((opt) =>
      opt
        .setName("year")
        .setDescription("Calendar year to summarize (defaults to configured year)")
        .setMinValue(2015)
        .setMaxValue(2100)
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("refresh")
        .setDescription("Re-scan the entire year to refresh older reaction counts")
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("include_threads")
        .setDescription("Include threads under this channel")
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("private")
        .setDescription("Only show the generated Rewind link to you")
        .setRequired(false),
    );
}
