import { SlashCommandBuilder } from "discord.js";

export * from "./config.js";

export function buildGenerateRewindCommand() {
  return new SlashCommandBuilder()
    .setName("generate-rewind")
    .setDescription("Generate an unlisted Channel Rewind link for this channel")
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
