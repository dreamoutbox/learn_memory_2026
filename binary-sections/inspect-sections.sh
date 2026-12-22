#!/usr/bin/env bash
# Compiles binary-sections/hello.c and prints its ELF sections, symbols and sizes
# (the commands from the Binary Sections tutorial page).
#
# Usage:
#   ./binary-sections/inspect-sections.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TUTORIAL_DIR="${SCRIPT_DIR}"
BINARY="${TUTORIAL_DIR}/hello"

gcc -g -o "${BINARY}" "${TUTORIAL_DIR}/hello.c"
"${BINARY}"

echo "--- sections"
readelf -S -W "${BINARY}" | grep -E "\.(text|rodata|data|bss) "
echo "--- symbols"
nm "${BINARY}" | grep -E " (initialized|zeroed|message|main)$"
echo "--- .rodata"
objdump -s -j .rodata "${BINARY}"
echo "--- size"
size "${BINARY}"
