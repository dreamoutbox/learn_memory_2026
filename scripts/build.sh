#!/usr/bin/env bash
# Builds the static site into _site/ for GitHub Pages deployment.
# Copies index.html, .nojekyll, css/, and every topic directory containing index.html.
#
# Usage:
#   ./scripts/build.sh
#   OUTPUT_DIR=dist ./scripts/build.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUTPUT_DIR="${OUTPUT_DIR:-${ROOT_DIR}/_site}"

rm -rf "${OUTPUT_DIR}"
mkdir -p "${OUTPUT_DIR}"

cp "${ROOT_DIR}/index.html" "${OUTPUT_DIR}/index.html"
cp "${ROOT_DIR}/.nojekyll" "${OUTPUT_DIR}/.nojekyll"
cp -R "${ROOT_DIR}/css" "${OUTPUT_DIR}/css"

for dir in "${ROOT_DIR}"/*/; do
  name="$(basename "${dir}")"
  case "${name}" in
    _site|.git|.github|scripts|css)
      continue
      ;;
  esac
  if [[ -f "${dir}/index.html" ]]; then
    cp -R "${dir}" "${OUTPUT_DIR}/${name}"
  fi
done

echo "Built static site in ${OUTPUT_DIR}"
