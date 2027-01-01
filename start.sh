#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DEVCONTAINER_BIN=""

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Error: '$1' is required but not installed or not in PATH." >&2
    exit 1
  fi
}

resolve_devcontainer() {
  if command -v devcontainer >/dev/null 2>&1; then
    DEVCONTAINER_BIN="$(command -v devcontainer)"
  elif [ -x "$HOME/.devcontainers/bin/devcontainer" ]; then
    DEVCONTAINER_BIN="$HOME/.devcontainers/bin/devcontainer"
  else
    echo "Error: 'devcontainer' is required but not installed or not in PATH." >&2
    exit 1
  fi
}

dc_up() {
  echo "Starting Podman devcontainer..."
  "$DEVCONTAINER_BIN" up --docker-path podman --workspace-folder "$ROOT_DIR"
}

dc_exec() {
  "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" "$@"
}

ensure_deps_built() {
  if [ ! -d "$ROOT_DIR/core/dist" ]; then
    echo "Building @rewind/core..."
    dc_exec pnpm --filter @rewind/core build
  fi
  if [ ! -d "$ROOT_DIR/collector/dist" ]; then
    echo "Building @rewind/collector..."
    dc_exec pnpm --filter @rewind/collector build
  fi
}

usage() {
  cat <<'EOF'
Usage: ./start.sh [command]

Commands:
  dev          Start devcontainer and launch Vite (http://localhost:5173) (default)
  sample       Generate sample snapshot (?r=sample) and launch Vite
  check-bot    Verify Discord Bot token, channel permissions, and Message Content intent
  collect ...  Run one-off live Discord CLI collector (passes extra flags like --refresh, --from-cache)
  bot          Start the local /generate-rewind Discord bot only (Gateway)
  bot-http     Start the serverless HTTP Interactions server locally (http://localhost:8080)
  register-commands  Register /generate-rewind slash command via Discord REST API
  live         Start Vite web server AND the /generate-rewind Discord bot together
  check        Run build, typecheck, lint, format:check, and test inside devcontainer
  exec ...     Run an arbitrary command inside the devcontainer (e.g. ./start.sh exec pnpm test)
  -h, --help   Show this help message
EOF
}

main() {
  local cmd="${1:-dev}"

  case "$cmd" in
    -h|--help|help)
      usage
      exit 0
      ;;
  esac

  require_cmd podman
  resolve_devcontainer

  case "$cmd" in
    dev)
      dc_up
      ensure_deps_built
      echo "Starting Vite dev server at http://localhost:5173 ..."
      if [ -f "$ROOT_DIR/web/public/data/rewinds/sample/rewind.json" ]; then
        echo "Sample Rewind available at: http://localhost:5173/?r=sample"
      fi
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm dev
      ;;
    sample)
      dc_up
      ensure_deps_built
      echo "Generating sample snapshot..."
      dc_exec pnpm --filter @rewind/collector start -- --sample
      echo "Starting Vite dev server at http://localhost:5173/?r=sample ..."
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm dev:sample
      ;;
    check-bot)
      dc_up
      ensure_deps_built
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm check:bot
      ;;
    collect)
      shift
      dc_up
      ensure_deps_built
      if [ "$#" -gt 0 ]; then
        exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm collect -- "$@"
      else
        exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm collect
      fi
      ;;
    bot)
      dc_up
      ensure_deps_built
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm bot
      ;;
    bot-http)
      dc_up
      ensure_deps_built
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm bot:http
      ;;
    register-commands)
      dc_up
      ensure_deps_built
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm register-commands
      ;;
    live)
      dc_up
      ensure_deps_built
      echo "Starting Vite (http://localhost:5173) and /generate-rewind Discord Bot..."
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" \
        bash -c 'trap "kill 0" EXIT INT TERM; pnpm dev & pnpm bot & wait'
      ;;
    check)
      dc_up
      dc_exec pnpm build
      dc_exec pnpm typecheck
      dc_exec pnpm lint
      dc_exec pnpm format:check
      dc_exec pnpm test
      ;;
    exec)
      shift
      if [ "$#" -eq 0 ]; then
        echo "Error: 'exec' requires a command (e.g. ./start.sh exec pnpm test)." >&2
        exit 1
      fi
      dc_up
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" "$@"
      ;;
    *)
      echo "Unknown command: $cmd" >&2
      usage >&2
      exit 1
      ;;
  esac
}

main "$@"
