import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createRewindAssetsMiddleware } from "./src/dev/rewindAssetsMiddleware";

function serveLiveRewindAssets(): Plugin {
  return {
    name: "serve-live-rewind-assets",
    configureServer(server) {
      server.middlewares.use(createRewindAssetsMiddleware(server.config.publicDir));
    },
  };
}

export default defineConfig({
  base: "./",
  envDir: "..",
  plugins: [react(), serveLiveRewindAssets()],
  server: {
    host: true,
    port: 5173,
  },
});
