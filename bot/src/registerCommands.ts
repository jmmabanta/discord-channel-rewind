import { loadRootEnv } from "@rewind/collector";
import { REST, Routes, type APIUser } from "discord.js";
import { buildGenerateRewindCommand, loadBotConfig } from "./command.js";

async function main(): Promise<void> {
  loadRootEnv();
  const config = loadBotConfig(process.env, { requireBotToken: true });
  const rest = new REST({ version: "10" }).setToken(config.discordBotToken);

  let applicationId = process.env.DISCORD_APPLICATION_ID?.trim() ?? "";
  if (!applicationId) {
    const me = (await rest.get(Routes.user("@me"))) as APIUser;
    applicationId = me.id;
  }

  const body = [buildGenerateRewindCommand().toJSON()];
  if (config.discordGuildId) {
    await rest.put(Routes.applicationGuildCommands(applicationId, config.discordGuildId), {
      body,
    });
    console.log(
      `Registered /generate-rewind to guild ${config.discordGuildId} (application ${applicationId}).`,
    );
  } else {
    await rest.put(Routes.applicationCommands(applicationId), { body });
    console.log(
      `Registered /generate-rewind globally (application ${applicationId}; may take up to 1 hour to propagate).`,
    );
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
