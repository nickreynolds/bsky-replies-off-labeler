#!/usr/bin/env bash
# Nightly SQLite backup to the NAS (or anywhere). Uses SQLite's online backup,
# so it's safe while the labeler is running.
#   crontab -e
#   15 3 * * * /opt/bsky-replies-off-labeler/deploy/backup.sh /opt/bsky-replies-off-labeler/data/labels.db /mnt/nas/backups/labeler
set -euo pipefail
DB="${1:?usage: backup.sh <labels.db> <dest-dir>}"
DEST="${2:?usage: backup.sh <labels.db> <dest-dir>}"
mkdir -p "$DEST"
OUT="$DEST/labels-$(date +%F).db"
sqlite3 "$DB" ".backup '$OUT'"
# keep 14 days
find "$DEST" -name 'labels-*.db' -mtime +14 -delete
