# AGENTS.md

## Project Overview & Stack

**Discord Channel Rewind** generates a "Greatest Hits" / "Rewind"-style slideshow website for a Discord text channel over a configurable calendar year.

- **Architecture**: Official Discord REST API collector (`@discordjs/rest` + `discord-api-types/v10`, Bot token only) -> static JSON snapshot (`rewind.json`) + locally downloaded winning media/avatars -> host-agnostic static React slideshow (`packages/web/dist/`) deployable locally or for free on GitHub Pages / Cloudflare Pages.
- **Stack**: TypeScript monorepo (`pnpm` workspaces), Node.js 22 LTS, Vite + React 19, Vitest, ESLint, Prettier.
- **Devcontainer**: All development, dependency installation, builds, linting, and tests run inside the Podman devcontainer (`.devcontainer/devcontainer.json`).

### Quick Start (`./start.sh`)

Use the root startup script to avoid typing full `devcontainer` commands:

```bash
# Start devcontainer, generate sample data if missing, and launch Vite (http://localhost:5173)
./start.sh

# Regenerate sample data and launch Vite
./start.sh sample

# Run live collector (requires DISCORD_BOT_TOKEN and DISCORD_CHANNEL_ID in .env)
./start.sh collect

# Run all Definition of Done checks (build, typecheck, lint, format:check, test)
./start.sh check

# Run any command inside the devcontainer
./start.sh exec pnpm test
```

### Exact Commands (Run Inside Devcontainer)

Start or attach to the devcontainer from the host:

```bash
devcontainer up --docker-path podman --workspace-folder .
```

Run workspace commands inside the devcontainer:

```bash
# Install dependencies
devcontainer exec --docker-path podman --workspace-folder . pnpm install

# Build all packages (@rewind/core must build before dependent builds/typechecks)
devcontainer exec --docker-path podman --workspace-folder . pnpm build

# Typecheck all packages
devcontainer exec --docker-path podman --workspace-folder . pnpm typecheck

# Lint & format check
devcontainer exec --docker-path podman --workspace-folder . pnpm lint
devcontainer exec --docker-path podman --workspace-folder . pnpm format:check

# Run unit tests
devcontainer exec --docker-path podman --workspace-folder . pnpm test

# Generate a sample snapshot without Discord credentials
devcontainer exec --docker-path podman --workspace-folder . pnpm --filter @rewind/collector start -- --sample

# Run live collector (requires DISCORD_BOT_TOKEN and DISCORD_CHANNEL_ID in .env)
devcontainer exec --docker-path podman --workspace-folder . pnpm collect

# Start local Vite dev server (http://localhost:5173)
devcontainer exec --docker-path podman --workspace-folder . pnpm dev
```

## File & Module Ownership

| Path                                                                                                               | Responsibility                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `.devcontainer/`                                                                                                   | Podman-compatible devcontainer definition and container tooling                                                                    |
| `start.sh`                                                                                                         | Host convenience script wrapping Podman `devcontainer up`/`exec` for dev, sample, collect, check, and arbitrary commands           |
| `packages/core/`                                                                                                   | Shared domain types (`RewindSnapshot`, `RewindMessage`), exclusive media classifier, tie-breaker, and pluggable `CategoryRegistry` |
| `packages/collector/`                                                                                              | Official Discord REST API collector CLI, env config validation, snapshot writer, and winning media downloader                      |
| `packages/web/`                                                                                                    | Static Vite + React slideshow website consuming `rewind.json` and downloaded media assets                                          |
| Root config (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `vitest.config.ts`) | Workspace orchestration, strict TypeScript defaults, linting, formatting, and test runner                                          |

## "Never Do" Boundaries

- **Never scrape Discord** or use user tokens / unofficial APIs. Always use official Discord Bot APIs (`@discordjs/rest` / `discord-api-types`).
- **Never run destructive commands** (`rm -rf`, `git reset --hard`, `git push --force`, dropping data) without explicit user approval.
- **Never send external messages or posts** (e.g., posting to Discord channels, pushing to remote git repos, deploying publicly) without explicit user approval.
- **Never edit, log, or commit real secrets/tokens**. `.env` must remain gitignored; only commit `.env.example` with empty/safe placeholder values.

## Definition of Done

Before finishing any task:

1. All checks pass inside the Podman devcontainer:
   - `pnpm build`
   - `pnpm typecheck`
   - `pnpm lint`
   - `pnpm format:check`
   - `pnpm test`
2. Changes are split into atomic commits formatted with Conventional Commits (`<type>(<scope>): <description>`).
3. `AGENTS.md` and `.env.example` are updated whenever commands, structure, or required environment variables change.

## Task-Specific Skills

- Repo-specific `SKILL.md` files live under `.agents/skills/<skill-name>/SKILL.md`.
- None are defined yet; add focused skills there when recurring workflows emerge (e.g., adding a new Rewind category or deploying to GitHub/Cloudflare Pages).
