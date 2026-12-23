#!/usr/bin/env bash
# Build TaalLab on the Mac and copy it to the music VM.
# Tailscale Serve on the VM serves /srv/taallab/site over HTTPS (one-time setup: deploy/README.md).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(dirname "$here")"

if [[ ! -f "$here/.env" ]]; then
	echo "Missing deploy/.env — copy deploy/.env.example and fill it in." >&2
	exit 1
fi
# shellcheck disable=SC1091
source "$here/.env"
: "${TAALLAB_HOST:?set TAALLAB_HOST in deploy/.env}"
: "${TAALLAB_SSH:?set TAALLAB_SSH in deploy/.env}"

echo "→ Building (Rust DSP + app)"
(cd "$root/app" && npm run build)

echo "→ Uploading"
# --delete removes old build files on the VM so stale hashed assets don't pile up.
rsync -az --delete "$root/app/dist/" "$TAALLAB_SSH:/srv/taallab/site/"

echo "✓ Live at https://$TAALLAB_HOST  (hard-reload open tabs: Cmd-Shift-R)"
