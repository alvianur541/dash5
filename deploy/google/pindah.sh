#!/usr/bin/env bash
set -euo pipefail

PROJECT="${PROJECT:-project-12c1135d-8b33-4198-a7e}"
REGION="${REGION:-asia-southeast1}"
LAYANAN="${LAYANAN:-dash5-vertexai-proxy}"
SERVER="${SERVER:-dash5-db}"
EMBER="${EMBER:-$PROJECT-figures}"
ALAMAT_APP="${ALAMAT_APP:-https://dash5.my.id/api}"
SUPA_REF="${SUPA_REF:-ipoxxshvtkragylisogv}"
SUPA_HOST="${SUPA_HOST:-aws-1-ap-southeast-1.pooler.supabase.com}"
SUPA_USER="postgres.$SUPA_REF"
SINI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KERJA="${KERJA:-$HOME/dash5-pindah}"
PORT=5434
WADAH=dash5-pindah-proxy
S_ADMIN=dash5-db-admin
S_APP=dash5-db-app
S_LOGIN=dash5-login-key
HARIAN=(chat_sessions usage_logs live_sessions message_feedback bookmarks user_niks)

g() { gcloud --project="$PROJECT" --quiet "$@" </dev/null; }
gagal() { echo "BERHENTI: $*" >&2; exit 1; }
setuju() { local j; read -rp "$1 Ketik SETUJU untuk lanjut: " j; [ "$j" = SETUJU ] || gagal "dibatalkan, tidak ada yang diubah."; }
layanan() { g run services describe "$LAYANAN" --region="$REGION" --format=json; }
env_layanan() { layanan | jq -r --arg n "$1" '.spec.template.spec.containers[0].env[]? | select(.name == $n) | .value // empty'; }
rahasia() { g secrets versions access latest --secret="$1"; }
ada_rahasia() { g secrets versions describe latest --secret="$1" >/dev/null 2>&1; }

sudah_utama() {
  local nilai
  nilai="$(env_layanan DATA_UTAMA)" || gagal "keadaan server app tidak bisa dibaca."
  [ "$nilai" = google ]
}

simpan_rahasia() {
  g secrets describe "$1" >/dev/null 2>&1 || g secrets create "$1" --replication-policy=user-managed --locations="$REGION"
  gcloud --project="$PROJECT" --quiet secrets versions add "$1" --data-file=- >/dev/null
}

identitas() {
  local metode="$1" jalur="$2"; shift 2
  curl -sS -X "$metode" "https://identitytoolkit.googleapis.com/$jalur" -H "Authorization: Bearer $(gcloud auth print-access-token)" \
    -H "x-goog-user-project: $PROJECT" -H 'Content-Type: application/json' "$@"
}

pg() { docker run --rm -i --network host -e PGPASSWORD -v "$SINI:/sql:ro" -v "$KERJA:/kerja" postgres:17 "$@"; }
google() { PGPASSWORD="$SANDI_ADMIN" pg psql -X -q -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d dash5 "$@"; }
supabase() { PGPASSWORD="$SUPA_SANDI" pg psql -X -q -At -v ON_ERROR_STOP=1 -d "host=$SUPA_HOST port=5432 user=$SUPA_USER dbname=postgres sslmode=require" "$@"; }

siapkan_kerja() { umask 077; mkdir -p "$KERJA"; chmod 700 "$KERJA"; }

tanya_sandi() {
  [ -n "${SUPA_SANDI:-}" ] && return
  read -rsp "Sandi database Supabase (tidak ditampilkan): " SUPA_SANDI; echo
  export SUPA_SANDI
  [ "$(supabase -c 'select 1' </dev/null)" = 1 ] || gagal "tidak bisa masuk ke Supabase."
}

sambung() {
  local alamat token
  SANDI_ADMIN="$(rahasia "$S_ADMIN")"
  alamat="$(g sql instances describe "$SERVER" --format='value(connectionName)')"
  token="$(gcloud auth print-access-token)"
  docker rm -f "$WADAH" >/dev/null 2>&1 || true
  CSQL_PROXY_TOKEN="$token" docker run -d --name "$WADAH" --network host -e CSQL_PROXY_TOKEN \
    gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.28.4 --address 127.0.0.1 --port "$PORT" "$alamat" >/dev/null
  trap 'docker rm -f "$WADAH" >/dev/null 2>&1 || true' EXIT
  for _ in $(seq 20); do pg pg_isready -q -h 127.0.0.1 -p "$PORT" </dev/null && return; sleep 2; done
  docker logs "$WADAH" 2>&1 | tail -5
  gagal "server database Google tidak bisa dihubungi."
}

cek() {
  echo "Akun: $(gcloud config get-value account 2>/dev/null)"
  echo "Tagihan aktif: $(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)' </dev/null)"
  echo "Server database $SERVER: $(g sql instances describe "$SERVER" --format='value(state)' 2>/dev/null || echo 'belum ada')"
  echo "Tempat gambar: $(g storage buckets describe "gs://$EMBER" --format='value(name)' 2>/dev/null || echo 'belum ada')"
  for s in "$S_ADMIN" "$S_APP" "$S_LOGIN"; do echo "Kunci $s: $(ada_rahasia "$s" && echo ada || echo 'belum ada')"; done
  echo "Jalur Google di server app: $([ "$(env_layanan GOOGLE_DATA)" = on ] && echo menyala || echo mati)"
  echo "Data utama app: $(sudah_utama && echo Google || echo Supabase)"
}

buat_login() {
  local hasil kunci
  identitas POST "v2/projects/$PROJECT/identityPlatform:initializeAuth" -d '{}' >/dev/null
  hasil="$(identitas PATCH "admin/v2/projects/$PROJECT/config?updateMask=signIn.email,signIn.anonymous,client.permissions,emailPrivacyConfig" \
    -d '{"signIn":{"email":{"enabled":true,"passwordRequired":true},"anonymous":{"enabled":false}},"client":{"permissions":{"disabledUserSignup":true,"disabledUserDeletion":true}},"emailPrivacyConfig":{"enableImprovedEmailPrivacy":true}}')"
  if ! jq -e '.client.permissions.disabledUserSignup == true and .signIn.email.enabled == true' <<< "$hasil" >/dev/null; then
    jq -r '.error.message // .' <<< "$hasil"
    gagal "layanan login belum bisa disetel. Tunggu 2 menit lalu jalankan 'buat' lagi, yang sudah jadi tidak diulang."
  fi
  if ! ada_rahasia "$S_LOGIN"; then
    kunci="$(g services api-keys list --filter='displayName=dash5-login' --format='value(name)' --limit=1)"
    if [ -z "$kunci" ]; then
      g services api-keys create --display-name=dash5-login --api-target=service=identitytoolkit.googleapis.com --api-target=service=securetoken.googleapis.com >/dev/null 2>&1 || true
      kunci="$(g services api-keys list --filter='displayName=dash5-login' --format='value(name)' --limit=1)"
    fi
    [ -n "$kunci" ] || gagal "kunci login tidak terbuat."
    g services api-keys get-key-string "$kunci" --format='value(keyString)' | tr -d '\n' | simpan_rahasia "$S_LOGIN"
  fi
  echo "Login: siap, pendaftaran sendiri ditutup"
}

buat() {
  local akun keadaan
  echo "Yang dibuat: server PostgreSQL 17 (1 CPU, RAM 3,75 GB, $REGION, cadangan harian 7 hari, terkunci dari penghapusan), tempat gambar tertutup, layanan login."
  setuju "Mulai saat ini server database ditagih, kira-kira Rp 1,1 juta per bulan."
  siapkan_kerja
  g services enable sqladmin.googleapis.com identitytoolkit.googleapis.com securetoken.googleapis.com secretmanager.googleapis.com apikeys.googleapis.com storage.googleapis.com
  ada_rahasia "$S_ADMIN" || openssl rand -hex 24 | tr -d '\n' | simpan_rahasia "$S_ADMIN"
  ada_rahasia "$S_APP" || openssl rand -hex 24 | tr -d '\n' | simpan_rahasia "$S_APP"
  if ! g sql instances describe "$SERVER" >/dev/null 2>&1; then
    g sql instances create "$SERVER" --database-version=POSTGRES_17 --edition=enterprise --tier=db-custom-1-3840 --region="$REGION" \
      --availability-type=zonal --storage-type=SSD --storage-size=10GB --storage-auto-increase --storage-auto-increase-limit=50 \
      --backup --backup-start-time=18:00 --retained-backups-count=7 --maintenance-window-day=SUN --maintenance-window-hour=19 \
      --database-flags=cloudsql.enable_pg_cron=on,cron.database_name=dash5 --connector-enforcement=REQUIRED --deletion-protection \
      --root-password="$(rahasia "$S_ADMIN")" --async >/dev/null
  fi
  echo "Menunggu server siap (5 sampai 15 menit) ..."
  for _ in $(seq 100); do
    keadaan="$(g sql instances describe "$SERVER" --format='value(state)' 2>/dev/null || true)"
    [ "$keadaan" = RUNNABLE ] && break
    [ "$keadaan" = FAILED ] && gagal "server gagal dibuat."
    sleep 15
  done
  [ "$keadaan" = RUNNABLE ] || gagal "server belum siap. Jalankan 'buat' lagi beberapa menit lagi."
  g sql databases describe dash5 --instance="$SERVER" >/dev/null 2>&1 || g sql databases create dash5 --instance="$SERVER"
  g storage buckets describe "gs://$EMBER" >/dev/null 2>&1 || g storage buckets create "gs://$EMBER" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
  buat_login
  akun="$(layanan | jq -r '.spec.template.spec.serviceAccountName // empty')"
  akun="serviceAccount:${akun:-$(g projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com}"
  g iam roles describe dash5GantiSandi >/dev/null 2>&1 || g iam roles create dash5GantiSandi --title='Dash5 ganti sandi' --permissions=firebaseauth.users.update --stage=GA >/dev/null
  g projects add-iam-policy-binding "$PROJECT" --member="$akun" --role=roles/cloudsql.client --condition=None >/dev/null
  g projects add-iam-policy-binding "$PROJECT" --member="$akun" --role="projects/$PROJECT/roles/dash5GantiSandi" --condition=None >/dev/null
  g storage buckets add-iam-policy-binding "gs://$EMBER" --member="$akun" --role=roles/storage.objectViewer >/dev/null
  for s in "$S_APP" "$S_LOGIN"; do g secrets add-iam-policy-binding "$s" --member="$akun" --role=roles/secretmanager.secretAccessor >/dev/null; done
  echo "Selesai. Lanjut: bash deploy/google/pindah.sh salin"
}

salin_akun() {
  local hasil
  supabase -f /sql/akun.sql </dev/null > "$KERJA/akun.json"
  jq -e '.users | length > 0' "$KERJA/akun.json" >/dev/null || gagal "daftar akun Supabase tidak terbaca."
  hasil="$(identitas POST "v1/projects/$PROJECT/accounts:batchCreate" -d @"$KERJA/akun.json")"
  if ! jq -e '.error == null' <<< "$hasil" >/dev/null; then
    jq -r '.error' <<< "$hasil" | head -20
    rm -f "${KERJA:?}/akun.json"
    gagal "akun belum tersalin."
  fi
  jq -r '"Akun tersalin: \(.users | length), aktif \([.users[] | select(.disabled | not)] | length), teknisi \([.users[] | select(.customAttributes | fromjson | .app_metadata.audience == "technician")] | length)"' "$KERJA/akun.json"
  jq -r '.users[] | [.localId, .email, (.customAttributes | fromjson | .app_metadata | tojson), (.createdAt | tonumber / 1000 | floor | todate)] | @csv' "$KERJA/akun.json" > "$KERJA/akun.csv"
  rm -f "${KERJA:?}/akun.json"
}

salin_gambar() {
  local kunci akun sandi
  kunci="$(env_layanan SUPABASE_ANON_KEY)"
  [ -n "$kunci" ] || gagal "alamat Supabase di server app tidak terbaca."
  echo "Gambar diambil memakai akun app Boss sendiri (akun teknisi)."
  read -rp "NIK atau email: " akun
  read -rsp "Sandi app (tidak ditampilkan): " sandi; echo
  supabase -c "select name || '|' || (metadata->>'size') from storage.objects where bucket_id = 'manual-figures' order by name" </dev/null > "$KERJA/gambar.txt"
  mkdir -p "$KERJA/gambar"
  SUPA_ALAMAT="https://$SUPA_REF.supabase.co" SUPA_KUNCI="$kunci" APP_AKUN="$akun" APP_SANDI="$sandi" \
    python3 -I "$SINI/gambar.py" "$KERJA/gambar.txt" "$KERJA/gambar" </dev/null \
    || gagal "gambar belum lengkap. Jalankan 'pindah.sh gambar' lagi, yang sudah terambil tidak diulang."
  g storage rsync --recursive "$KERJA/gambar" "gs://$EMBER" >/dev/null 2>&1 || gagal "unggah gambar terputus. Jalankan 'pindah.sh gambar' lagi."
  cocok_gambar
}

cocok_gambar() {
  local dari ke
  dari="$(awk -F'|' '{ n++; b += $2 } END { printf "%d %.0f", n, b }' "$KERJA/gambar.txt")"
  ke="$(g storage ls --recursive --long "gs://$EMBER/**" | awk '$1 ~ /^[0-9]+$/ && $3 ~ /^gs:/ { n++; b += $1 } END { printf "%d %.0f", n, b }')"
  if [ "$dari" = "$ke" ]; then echo "Gambar SAMA (jumlah dan byte): $dari"; else echo "Gambar BEDA: Supabase $dari, Google $ke"; fi
}

naikkan_nomor() {
  google >/dev/null <<'SQL'
select setval(pg_get_serial_sequence('public.usage_logs', 'id'), (select coalesce(max(id), 0) + 1000000 from public.usage_logs));
select setval(pg_get_serial_sequence('public.live_sessions', 'id'), (select coalesce(max(id), 0) + 1000000 from public.live_sessions));
select setval(pg_get_serial_sequence('public.message_feedback', 'id'), (select coalesce(max(id), 0) + 1000000 from public.message_feedback));
SQL
}

salin_database() {
  echo "Menyalin database dari Supabase (hanya membaca) ..."
  PGPASSWORD="$SUPA_SANDI" pg pg_dump -d "host=$SUPA_HOST port=5432 user=$SUPA_USER dbname=postgres sslmode=require" \
    -Fc -Z1 -n public -n dash_private --no-owner --no-toast-compression --no-comments --no-publications --no-subscriptions -f /kerja/salinan.dump </dev/null
  pg pg_restore -l /kerja/salinan.dump </dev/null | grep -vE ' (SCHEMA - public|ACL - SCHEMA public|DEFAULT ACL) ' > "$KERJA/isi.lst"
  if [ "$(google -c "select count(*) from pg_namespace where nspname in ('auth', 'dash_private')" </dev/null)" != 0 ]; then
    google -f /sql/kosongkan.sql </dev/null
  fi
  google -f /sql/sebelum.sql </dev/null
  google -c "copy auth.users (id, email, raw_app_meta_data, created_at) from stdin with (format csv)" < "$KERJA/akun.csv"
  PGPASSWORD="$SANDI_ADMIN" pg pg_restore -h 127.0.0.1 -p "$PORT" -U postgres -d dash5 -j 2 --no-owner --exit-on-error -L /kerja/isi.lst /kerja/salinan.dump </dev/null
  google -f /sql/sesudah.sql </dev/null
  google <<< "alter role authenticator password '$(rahasia "$S_APP")';"
  google -f /sql/jadwal.sql </dev/null >/dev/null
  naikkan_nomor
  rm -f "${KERJA:?}/salinan.dump" "${KERJA:?}/isi.lst" "${KERJA:?}/akun.csv"
  for _ in 1 2 3; do google -c 'call public.segarkan_korpus()' </dev/null; sleep 3; done
  [ "$(google -c "select count(*) from public.korpus_siap where sumber = 'selesai'" </dev/null)" = 1 ] || echo "Catatan: paket manual masih disusun, selesai sendiri dalam 10 menit."
  echo "Database tersalin."
}

salin() {
  ! sudah_utama || gagal "app sudah memakai Google. Menyalin ulang akan menimpa data teknisi."
  siapkan_kerja; tanya_sandi; sambung
  salin_akun
  salin_database
  cocok_isi
  salin_gambar
  echo "Lanjut: bash deploy/google/pindah.sh pasang"
}

gambar() { siapkan_kerja; tanya_sandi; salin_gambar; }

banding() {
  supabase -f "/sql/$1" </dev/null > "$KERJA/a.txt"
  google -f "/sql/$1" </dev/null > "$KERJA/b.txt"
  if diff "$KERJA/a.txt" "$KERJA/b.txt" > "$KERJA/beda.txt"; then
    echo "$2 SAMA PERSIS: $(wc -l < "$KERJA/b.txt") pemeriksaan"
  else
    echo "$2 ADA BEDA (< Supabase, > Google):"; cut -c1-200 "$KERJA/beda.txt" | head -20
  fi
}

cocok_isi() { banding bentuk.sql "Susunan"; banding isi.sql "Manual"; banding isi-harian.sql "Riwayat dan catatan"; }
cocok() { siapkan_kerja; tanya_sandi; sambung; cocok_isi; [ ! -s "$KERJA/gambar.txt" ] || cocok_gambar; }

susul() {
  local t kolom ubah utama=1
  sudah_utama || utama=0
  siapkan_kerja; tanya_sandi; sambung
  [ "$utama" = 1 ] || salin_akun
  {
    echo 'begin;'
    if [ "$utama" = 0 ]; then
      echo 'create temp table akun_baru (id uuid, email text, meta jsonb, dibuat timestamptz);'
      echo "\\copy akun_baru from '/kerja/akun.csv' with (format csv)"
      echo 'insert into auth.users select * from akun_baru on conflict (id) do update set email = excluded.email, raw_app_meta_data = excluded.raw_app_meta_data;'
      echo "truncate $(printf ', public.%s' "${HARIAN[@]}" | cut -c3-);"
    fi
    for t in "${HARIAN[@]}"; do
      kolom="$(google -c "select string_agg(quote_ident(attname), ',' order by attnum) from pg_attribute where attrelid = 'public.$t'::regclass and attnum > 0 and not attisdropped and attgenerated = ''" </dev/null)"
      supabase -c "copy (select $kolom from public.$t) to stdout" </dev/null > "$KERJA/$t.txt"
      echo "create temp table baru_$t as select $kolom from public.$t limit 0;"
      echo "\\copy baru_$t from '/kerja/$t.txt'"
      ubah='do nothing'
      [ "$t" != chat_sessions ] || ubah='(id) do update set title = excluded.title, messages = excluded.messages, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at where t.user_id = excluded.user_id and greatest(excluded.updated_at, excluded.deleted_at) > greatest(t.updated_at, t.deleted_at)'
      echo "with masuk as (insert into public.$t as t ($kolom) overriding system value select $kolom from baru_$t on conflict $ubah returning 1)"
      echo "select '$t: ' || (select count(*) from baru_$t) || ' baris di Supabase, ' || (select count(*) from masuk) || ' baru masuk ke Google';"
    done
    echo 'commit;'
  } > "$KERJA/susul.sql"
  google -f /kerja/susul.sql </dev/null
  [ "$utama" = 1 ] || naikkan_nomor
  for t in "${HARIAN[@]}"; do rm -f "${KERJA:?}/${t:?}.txt"; done
  rm -f "${KERJA:?}/susul.sql" "${KERJA:?}/akun.csv"
  [ "$utama" = 0 ] || { echo "Selesai. Data teknisi di Google tidak ditimpa."; return; }
  cocok_isi
}

pasang() {
  local alamat
  alamat="$(g sql instances describe "$SERVER" --format='value(connectionName)')"
  g run services update "$LAYANAN" --region="$REGION" --add-cloudsql-instances="$alamat" \
    --update-env-vars="GOOGLE_DATA=on,GOOGLE_DB_INSTANCE=$alamat,GOOGLE_BUCKET=$EMBER" \
    --update-secrets="GOOGLE_DB_PASSWORD=$S_APP:latest,GOOGLE_IDENTITY_KEY=$S_LOGIN:latest" >/dev/null
  curl -fsS --max-time 30 --retry 3 --retry-all-errors "$ALAMAT_APP/google/rest/v1/rpc/resolve_auth_email" \
    -H 'Content-Type: application/json' -d '{"p_nik":"tidak-ada"}' >/dev/null \
    || gagal "jalur Google belum menjawab. App teknisi tetap memakai Supabase."
  echo "Jalur Google menyala dan menjawab. App teknisi masih memakai Supabase."
}

utama() {
  setuju "Data Google menjadi data utama server app."
  g run services update "$LAYANAN" --region="$REGION" --update-env-vars=DATA_UTAMA=google >/dev/null
  echo "Selesai. Data utama: Google."
}

kembali() {
  g run services update "$LAYANAN" --region="$REGION" --remove-env-vars=DATA_UTAMA >/dev/null
  echo "Selesai. Data utama: Supabase."
}

case "${1:-}" in
  cek|buat|salin|gambar|cocok|susul|pasang|utama|kembali) "$1" ;;
  *) echo "Pakai: bash deploy/google/pindah.sh cek|buat|salin|gambar|cocok|susul|pasang|utama|kembali"; exit 1 ;;
esac
