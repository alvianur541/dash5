#!/usr/bin/env bash
set -euo pipefail

PROJECT="${PROJECT:-project-12c1135d-8b33-4198-a7e}"
SERVER="${SERVER:-dash5-db}"
PROXY="${PROXY:-cloud-sql-proxy}"
[ $# -gt 0 ] || { echo "Pakai: bash database/sambung.sh <perintah>, contoh: bash database/sambung.sh psql -f database/migrations/BERKAS.sql"; exit 1; }

export PGHOST=127.0.0.1 PGPORT="${PGPORT:-5436}" PGUSER=postgres PGDATABASE=dash5
PGPASSWORD="$(gcloud secrets versions access latest --secret=dash5-db-admin --project="$PROJECT")"
export PGPASSWORD
alamat="$(gcloud sql instances describe "$SERVER" --project="$PROJECT" --format='value(connectionName)')"
CSQL_PROXY_TOKEN="$(gcloud auth print-access-token)" "$PROXY" --address "$PGHOST" --port "$PGPORT" "$alamat" >/dev/null 2>&1 &
jalan=$!
trap 'kill "$jalan" 2>/dev/null || true' EXIT
for _ in $(seq 30); do (exec 3<>"/dev/tcp/$PGHOST/$PGPORT") 2>/dev/null && break; sleep 0.5; done
kill -0 "$jalan" 2>/dev/null || { echo "BERHENTI: tidak bisa tersambung ke $SERVER." >&2; exit 1; }
"$@"
