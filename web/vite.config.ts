import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createRewindAssetsMiddleware } from "./src/dev/rewindAssetsMiddleware.ts";
import { isSampleModeEnabled, withSampleQueryUrls } from "./src/dev/sampleModeUrls.ts";

function serveLiveRewindAssets(): Plugin {
  return {
    name: "serve-live-rewind-assets",
    configureServer(server) {
      server.middlewares.use(createRewindAssetsMiddleware(server.config.publicDir));
    },
  };
}

function sampleModeUrls(): Plugin {
  return {
    name: "sample-mode-urls",
    configureServer(server) {
      if (!isSampleModeEnabled(process.env.VITE_SAMPLE_MODE)) {
        return;
      }
      const originalPrintUrls = server.printUrls.bind(server);
      server.printUrls = () => {
        if (server.resolvedUrls) {
          server.resolvedUrls = withSampleQueryUrls(server.resolvedUrls);
        }
        originalPrintUrls();
      };
    },
  };
}

const SAMPLE_REWIND_YEAR = new Date().getUTCFullYear() - 1;

export default defineConfig({
  base: "./",
  envDir: "..",
  define: {
    __SAMPLE_REWIND_YEAR__: JSON.stringify(SAMPLE_REWIND_YEAR),
  },
  plugins: [react(), serveLiveRewindAssets(), sampleModeUrls()],
  server: {
    host: true,
    port: 5173,
  },
});
