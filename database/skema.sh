#!/usr/bin/env bash
set -euo pipefail

SINI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HASIL="$SINI/skema.sql"
SEMENTARA="$(mktemp)"
trap 'rm -f "$SEMENTARA"' EXIT

"${PG_DUMP:-pg_dump}" -h "${PGHOST:-127.0.0.1}" -p "${PGPORT:-5436}" -U postgres -d dash5 \
  --schema-only --no-owner --no-comments --no-publications --no-subscriptions -n public -n dash_private -n auth |
  tr -d '\r' |
  sed -E '/^(--|SET |SELECT pg_catalog\.set_config|\\(un)?restrict|CREATE SCHEMA public;|GRANT ALL ON SCHEMA public TO cloudsqlsuperuser;)/d; / SET \(pg_attver=[0-9]+\);$/d' |
  awk '/^CREATE POLICY mc_/ { lewati = 1 } lewati { if (/;$/) lewati = 0; next } !/ TO mc_[a-z_]+;$/' |
  cat -s > "$SEMENTARA"
grep -q '^CREATE TABLE public.documents' "$SEMENTARA" || { echo "BERHENTI: hasil tidak lengkap, skema.sql tidak diubah." >&2; exit 1; }
{ printf 'set check_function_bodies = false;\n'; cat "$SEMENTARA"; } > "$HASIL"
echo "skema.sql: $(wc -l < "$HASIL") baris"
