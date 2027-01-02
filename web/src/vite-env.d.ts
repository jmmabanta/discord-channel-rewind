/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DATA_BASE_URL?: string;
  readonly VITE_DISCORD_APPLICATION_ID?: string;
  readonly VITE_GITHUB_REPO_URL?: string;
  readonly VITE_SAMPLE_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __SAMPLE_REWIND_YEAR__: number;
