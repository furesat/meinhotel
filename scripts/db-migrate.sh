#!/usr/bin/env bash
# Applies new files from supabase/migrations to the live database.
#
# Why not `supabase db push`: the live project's own migration history was
# written from the SQL editor under different versions/names, so the CLI would
# try to re-run everything. We keep our own ledger instead
# (meinhotel_meta.schema_migrations) keyed by file name.
#
# First run: every file up to and including BASELINE was already applied by
# hand, so it is only recorded, never executed. Every later file runs once, in
# name order, in its own transaction together with its ledger row — a failing
# migration leaves nothing behind and stops the run.
#
# Usage: DATABASE_URL=postgresql://... scripts/db-migrate.sh [--dry-run]
set -euo pipefail

BASELINE="20260926120000_guest_card_austria.sql"
DIR="$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations"
DRY_RUN="${1:-}"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "::notice::DATABASE_URL is not set — skipping database migrations."
  exit 0
fi

PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -X -q -t -A)

"${PSQL[@]}" <<'SQL'
create schema if not exists meinhotel_meta;
revoke all on schema meinhotel_meta from public;
create table if not exists meinhotel_meta.schema_migrations (
  filename text primary key,
  checksum text not null,
  baseline boolean not null default false,
  applied_at timestamptz not null default now()
);
SQL

applied="$("${PSQL[@]}" -c "select filename from meinhotel_meta.schema_migrations")"

pending=0
for path in $(ls "$DIR"/*.sql | sort); do
  file="$(basename "$path")"
  grep -qxF "$file" <<<"$applied" && continue
  if [[ ! "$file" =~ ^[0-9]{12,14}_[a-z0-9_]+\.sql$ ]]; then
    echo "::error::unexpected migration file name: $file" >&2
    exit 1
  fi
  sum="$(sha256sum "$path" | cut -d' ' -f1)"

  if [[ "$file" < "$BASELINE" || "$file" == "$BASELINE" ]]; then
    [[ "$DRY_RUN" == "--dry-run" ]] && { echo "baseline  $file"; continue; }
    "${PSQL[@]}" -c "insert into meinhotel_meta.schema_migrations (filename, checksum, baseline) values ('$file', '$sum', true) on conflict do nothing"
    continue
  fi

  pending=$((pending + 1))
  if [[ "$DRY_RUN" == "--dry-run" ]]; then
    echo "pending   $file"
    continue
  fi
  echo "applying  $file"
  record="insert into meinhotel_meta.schema_migrations (filename, checksum) values ('$file', '$sum')"
  if grep -qiE '^\s*(begin|commit)\s*;' "$path"; then
    # The file manages its own transaction.
    "${PSQL[@]}" -f "$path"
    "${PSQL[@]}" -c "$record"
  else
    # -1 wraps the file and its ledger row in ONE transaction.
    "${PSQL[@]}" -1 -f "$path" -c "$record"
  fi
done

echo "done — ${pending} migration(s) $([[ "$DRY_RUN" == "--dry-run" ]] && echo pending || echo applied)."
