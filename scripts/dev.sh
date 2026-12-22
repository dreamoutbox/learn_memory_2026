#!/usr/bin/env bash
# Starts a local static web server with file watching and automatic browser reload.
# Uses Python standard library only (no extra dependencies).
#
# Usage:
#   ./scripts/dev.sh
#   ./scripts/dev.sh --port 3000
#   ./scripts/dev.sh --host 0.0.0.0 --port 8080

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

exec python3 "${SCRIPT_DIR}/dev-server.py" "$@"
