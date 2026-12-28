#!/usr/bin/env bash
# Installs the language runtimes CodeCollab supports into a running Piston.
# Versions MUST match server/services/piston.ts (RUNTIMES). Re-running is safe.
#
# Usage: ./install-packages.sh [PISTON_URL]   (default http://localhost:2000)
set -euo pipefail

PISTON_URL="${1:-http://localhost:2000}"

# language:version pairs — keep in sync with RUNTIMES in server/services/piston.ts
PACKAGES=(
  "python:3.12.0"
  "node:20.11.1"
  "typescript:5.0.3"
  "java:15.0.2"
  "gcc:10.2.0"      # C / C++
  "go:1.16.2"
)

echo "Waiting for Piston at ${PISTON_URL} ..."
for _ in $(seq 1 60); do
  if curl -sf "${PISTON_URL}/api/v2/runtimes" >/dev/null 2>&1; then break; fi
  sleep 2
done

for pkg in "${PACKAGES[@]}"; do
  language="${pkg%%:*}"
  version="${pkg##*:}"
  echo "Installing ${language} ${version} ..."
  curl -s -X POST "${PISTON_URL}/api/v2/packages" \
    -H "Content-Type: application/json" \
    -d "{\"language\":\"${language}\",\"version\":\"${version}\"}" \
    | sed -E 's/.*/  -> &/'
  echo
done

echo "Installed runtimes:"
curl -s "${PISTON_URL}/api/v2/runtimes"
echo
