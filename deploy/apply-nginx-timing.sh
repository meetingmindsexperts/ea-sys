#!/usr/bin/env bash
#
# One-off (30 Nov 2026): put the "Request timing" block of deploy/nginx.conf
# into the LIVE nginx site file, test it and reload. Run it ON THE BOX:
#
#   cd /home/ubuntu/ea-sys && sudo bash deploy/apply-nginx-timing.sh
#
# The block goes in by script, not by hand, because the live file is Certbot's
# to rewrite and a paste in the wrong place is how a site goes down. It keeps a
# copy of the old file, lets nginx test the new one, and puts the old one back
# if nginx refuses it. Nothing is reloaded unless the test passed. Running it
# twice changes nothing.
#
# Afterwards, from a laptop: `npm run nginx:drift` should say identical.
# Delete this script once that is so (deploy/NGINX.md, History).
set -euo pipefail

LIVE="${LIVE:-/etc/nginx/sites-available/ea-sys}"
BACKUP_DIR="${BACKUP_DIR:-/root}"
REPO_CONF="$(cd "$(dirname "$0")" && pwd)/nginx.conf"

if grep -q "ea-sys-timing.log" "$LIVE"; then
  echo "Already applied: $LIVE has the timing block. Nothing changed."
  exit 0
fi

BLOCK="$(mktemp)"
NEW="$(mktemp)"
trap 'rm -f "$BLOCK" "$NEW"' EXIT

sed -n '/^# ── Request timing/,/^access_log .*ea-sys-timing/p' "$REPO_CONF" > "$BLOCK"
if [ ! -s "$BLOCK" ]; then
  echo "No timing block found in $REPO_CONF. Nothing changed."
  exit 1
fi

# The block, then a blank line, in front of the first server block.
awk 'NR==FNR { block = block $0 "\n"; next }
     /^server \{/ && !placed { printf "%s\n", block; placed = 1 }
     { print }' "$BLOCK" "$LIVE" > "$NEW"
if ! grep -q "ea-sys-timing.log" "$NEW"; then
  echo "Could not place the block: no line starting 'server {' in $LIVE. Nothing changed."
  exit 1
fi

BACKUP="$BACKUP_DIR/ea-sys-nginx-before-timing.$(date +%Y%m%d%H%M%S)"
cp -p "$LIVE" "$BACKUP"
# Written through the existing file, so its owner, mode and the sites-enabled link stay.
if ! cat "$NEW" > "$LIVE"; then
  cat "$BACKUP" > "$LIVE" || true
  echo "Could not write $LIVE (disk full?). The old file was put back from $BACKUP: check it before anything else."
  exit 1
fi

if ! nginx -t; then
  cat "$BACKUP" > "$LIVE"
  echo "nginx refused the change, so the old file is back and nothing was reloaded."
  echo "The old file is also kept at $BACKUP."
  exit 1
fi

systemctl reload nginx
echo "Done: nginx reloaded with request timing. The old file is at $BACKUP."
echo "Check it is writing:  sudo tail -3 /var/log/nginx/ea-sys-timing.log"
