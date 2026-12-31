#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SNAPSHOT_FILE="$ROOT_DIR/packages/web/public/data/rewind.json"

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

ensure_core_built() {
  if [ ! -d "$ROOT_DIR/packages/core/dist" ]; then
    echo "Building @rewind/core..."
    dc_exec pnpm --filter @rewind/core build
  fi
}

usage() {
  cat <<'EOF'
Usage: ./start.sh [command]

Commands:
  dev       Start devcontainer, generate sample data if missing, and launch Vite (default)
  sample    Start devcontainer, regenerate sample data, and launch Vite
  collect   Start devcontainer and run the live Discord collector (pnpm collect)
  check     Start devcontainer and run build, typecheck, lint, format:check, and test
  exec ...  Run an arbitrary command inside the devcontainer (e.g. ./start.sh exec pnpm test)
  -h, --help  Show this help message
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
      ensure_core_built
      if [ ! -f "$SNAPSHOT_FILE" ]; then
        echo "No snapshot found at packages/web/public/data/rewind.json; generating sample data..."
        dc_exec pnpm --filter @rewind/collector start -- --sample
      fi
      echo "Starting Vite dev server at http://localhost:5173 ..."
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm dev
      ;;
    sample)
      dc_up
      ensure_core_built
      echo "Generating sample snapshot..."
      dc_exec pnpm --filter @rewind/collector start -- --sample
      echo "Starting Vite dev server at http://localhost:5173 ..."
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm dev
      ;;
    collect)
      dc_up
      ensure_core_built
      exec "$DEVCONTAINER_BIN" exec --docker-path podman --workspace-folder "$ROOT_DIR" pnpm collect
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
