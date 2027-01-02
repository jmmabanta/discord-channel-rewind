#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CONTAINER_ENGINE="${CONTAINER_ENGINE:-}"
DEVCONTAINER_BIN=""
CLEANED_UP=0

resolve_container_engine() {
  if [ -n "$CONTAINER_ENGINE" ]; then
    if ! command -v "$CONTAINER_ENGINE" >/dev/null 2>&1; then
      echo "Error: CONTAINER_ENGINE '$CONTAINER_ENGINE' is not installed or not in PATH." >&2
      exit 1
    fi
    return
  fi

  if command -v docker >/dev/null 2>&1; then
    CONTAINER_ENGINE="docker"
  elif command -v podman >/dev/null 2>&1; then
    CONTAINER_ENGINE="podman"
  else
    echo "Error: A Docker-compatible container engine ('docker' or 'podman') is required but not installed or not in PATH." >&2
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

find_container_id() {
  "$CONTAINER_ENGINE" ps -q --filter "label=devcontainer.local_folder=$ROOT_DIR" | head -n 1
}

dc_up() {
  echo "Starting devcontainer..."
  if [ "$CONTAINER_ENGINE" = "docker" ]; then
    "$DEVCONTAINER_BIN" up --workspace-folder "$ROOT_DIR"
  else
    "$DEVCONTAINER_BIN" up --docker-path "$CONTAINER_ENGINE" --workspace-folder "$ROOT_DIR"
  fi
}

dc_stop() {
  local cid
  cid="$(find_container_id || true)"
  if [ -n "$cid" ]; then
    echo "Stopping devcontainer ($cid)..."
    "$CONTAINER_ENGINE" stop "$cid" >/dev/null || true
  fi
}

cleanup() {
  if [ "$CLEANED_UP" -eq 1 ]; then
    return
  fi
  CLEANED_UP=1
  dc_stop
}

enable_auto_stop() {
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

dc_exec() {
  if [ "$CONTAINER_ENGINE" = "docker" ]; then
    "$DEVCONTAINER_BIN" exec --workspace-folder "$ROOT_DIR" "$@"
  else
    "$DEVCONTAINER_BIN" exec --docker-path "$CONTAINER_ENGINE" --workspace-folder "$ROOT_DIR" "$@"
  fi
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
  stop         Stop the running devcontainer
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

  resolve_container_engine

  if [ "$cmd" = "stop" ]; then
    local cid
    cid="$(find_container_id || true)"
    if [ -n "$cid" ]; then
      dc_stop
    else
      echo "No running devcontainer found for this workspace."
    fi
    exit 0
  fi

  resolve_devcontainer

  case "$cmd" in
    dev)
      enable_auto_stop
      dc_up
      ensure_deps_built
      echo "Starting Vite dev server at http://localhost:5173 ..."
      if [ -f "$ROOT_DIR/web/public/data/rewinds/sample/rewind.json" ]; then
        echo "Sample Rewind available at: http://localhost:5173/?r=sample"
      fi
      dc_exec pnpm dev
      ;;
    sample)
      enable_auto_stop
      dc_up
      ensure_deps_built
      echo "Generating sample snapshot..."
      dc_exec pnpm --filter @rewind/collector start -- --sample
      echo "Starting Vite dev server at http://localhost:5173/?r=sample ..."
      dc_exec pnpm dev:sample
      ;;
    check-bot)
      if [ -z "$(find_container_id || true)" ]; then
        enable_auto_stop
      fi
      dc_up
      ensure_deps_built
      dc_exec pnpm check:bot
      ;;
    collect)
      shift
      if [ -z "$(find_container_id || true)" ]; then
        enable_auto_stop
      fi
      dc_up
      ensure_deps_built
      if [ "$#" -gt 0 ]; then
        dc_exec pnpm collect -- "$@"
      else
        dc_exec pnpm collect
      fi
      ;;
    bot)
      enable_auto_stop
      dc_up
      ensure_deps_built
      dc_exec pnpm bot
      ;;
    bot-http)
      enable_auto_stop
      dc_up
      ensure_deps_built
      dc_exec pnpm bot:http
      ;;
    register-commands)
      if [ -z "$(find_container_id || true)" ]; then
        enable_auto_stop
      fi
      dc_up
      ensure_deps_built
      dc_exec pnpm register-commands
      ;;
    live)
      enable_auto_stop
      dc_up
      ensure_deps_built
      echo "Starting Vite (http://localhost:5173) and /generate-rewind Discord Bot..."
      dc_exec bash -c 'trap "kill 0" EXIT INT TERM; pnpm dev & pnpm bot & wait'
      ;;
    check)
      if [ -z "$(find_container_id || true)" ]; then
        enable_auto_stop
      fi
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
      if [ -z "$(find_container_id || true)" ]; then
        enable_auto_stop
      fi
      dc_up
      dc_exec "$@"
      ;;
    *)
      echo "Unknown command: $cmd" >&2
      usage >&2
      exit 1
      ;;
  esac
}

main "$@"
