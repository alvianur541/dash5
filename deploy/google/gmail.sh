#!/usr/bin/env bash
set -euo pipefail

PROJECT="${PROJECT:-project-12c1135d-8b33-4198-a7e}"
REGION="${REGION:-asia-southeast1}"
LAYANAN="${LAYANAN:-dash5-vertexai-proxy}"
ALAMAT_APP="${ALAMAT_APP:-https://dash5.my.id/api}"
SITUS="${SITUS:-https://dash5.my.id}"
S_SURAT=dash5-email-sandi
PERAN=dash5GantiSandi
PERAN_ISI=firebaseauth.users.update,firebaseauth.users.create,firebaseauth.users.delete

g() { gcloud --project="$PROJECT" --quiet "$@" </dev/null; }
gagal() { echo "BERHENTI: $*" >&2; exit 1; }
setuju() { local j; read -rp "$1 Ketik SETUJU untuk lanjut: " j; [ "$j" = SETUJU ] || gagal "dibatalkan, tidak ada yang diubah."; }

akun_server() {
  local akun
  akun="$(g run services describe "$LAYANAN" --region="$REGION" --format='value(spec.template.spec.serviceAccountName)')"
  echo "${akun:-$(g projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com}"
}

identitas() {
  curl -sS "https://identitytoolkit.googleapis.com/v1/projects/$PROJECT/$1" -H "Authorization: Bearer $(gcloud auth print-access-token)" \
    -H "x-goog-user-project: $PROJECT" -H 'Content-Type: application/json' -d @-
}

izin() {
  local akun
  akun="$(akun_server)"
  g services enable iamcredentials.googleapis.com
  g iam roles update "$PERAN" --project="$PROJECT" --title='Dash5 kelola akun' --permissions="$PERAN_ISI" >/dev/null
  g iam service-accounts add-iam-policy-binding "$akun" --member="serviceAccount:$akun" \
    --role=roles/iam.serviceAccountTokenCreator --condition=None >/dev/null
  echo "Selesai. Server app boleh membuka akun yang disetujui dan memberi sesi login."
}

nyalakan() {
  local id="${1:-}"
  [ -n "$id" ] || read -rp "Client ID (berakhiran .apps.googleusercontent.com): " id
  [[ "$id" =~ ^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$ ]] || gagal "itu bukan Client ID. Client secret tidak diperlukan, jangan dimasukkan."
  g run services update "$LAYANAN" --region="$REGION" --update-env-vars="GOOGLE_LOGIN_CLIENT_ID=$id,GOOGLE_SERVER_ACCOUNT=$(akun_server)" >/dev/null
  curl -fsS --max-time 30 --retry 3 --retry-all-errors "$ALAMAT_APP/google/auth/v1/settings" | grep -qF "$id" || gagal "server belum memakai Client ID baru. Login lama tetap jalan."
  echo "Tombol 'Masuk / Daftar dengan Google' menyala."
}

matikan() {
  g run services update "$LAYANAN" --region="$REGION" --remove-env-vars=GOOGLE_LOGIN_CLIENT_ID >/dev/null
  echo "Tombol 'Masuk / Daftar dengan Google' mati. Login NIK dan sandi tetap jalan."
}

pengelola() {
  local email="${1:-}" hasil isi
  [ -n "$email" ] || read -rp "Email akun yang menjadi pengelola: " email
  hasil="$(jq -n --arg e "$email" '{email: [$e]}' | identitas accounts:lookup)"
  isi="$(jq -c '.users[0] // empty | {localId, customAttributes: ((.customAttributes // "{}" | fromjson) | .app_metadata.pengelola = true | tojson)}' <<< "$hasil")"
  [ -n "$isi" ] || gagal "akun tidak ditemukan."
  setuju "$email boleh menyetujui dan mencabut akun teknisi."
  hasil="$(identitas accounts:update <<< "$isi")"
  jq -e '.localId' <<< "$hasil" >/dev/null || gagal "$(jq -r '.error.message // "akun belum diubah."' <<< "$hasil")"
  echo "Selesai. Menu 'Akun Teknisi' muncul sesudah akun itu keluar lalu masuk lagi."
}

email() {
  local pengirim="${1:-}" pengelola sandi akun versi
  [ -n "$pengirim" ] || read -rp "Gmail pengirim: " pengirim
  [[ "$pengirim" =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]] || gagal "alamat pengirim tidak sah."
  read -rp "Email yang menerima kabar pendaftar (Enter = sama): " pengelola
  pengelola="${pengelola:-$pengirim}"
  [[ "$pengelola" =~ ^[^[:space:]@,]+@[^[:space:]@,]+$ ]] || gagal "alamat penerima tidak sah."
  read -rsp "Sandi aplikasi Google, 16 huruf (tidak tampil saat ditempel): " sandi; echo
  sandi="${sandi//[[:space:]]/}"
  [[ "$sandi" =~ ^[a-z]{16}$ ]] || gagal "sandi aplikasi harus 16 huruf kecil. Jangan pakai sandi Gmail biasa."
  DARI="$pengirim" KE="$pengelola" SANDI="$sandi" python3 -c '
import os, smtplib, sys
from email.message import EmailMessage
m = EmailMessage()
m["From"], m["To"], m["Subject"] = os.environ["DARI"], os.environ["KE"], "Uji email Hexindo Technical Assistant"
m.set_content("Email pemberitahuan pendaftar sudah tersambung.")
try:
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20) as s:
        s.login(os.environ["DARI"], os.environ["SANDI"])
        s.send_message(m)
except smtplib.SMTPAuthenticationError:
    sys.exit("Google menolak sandi aplikasi itu.")
except OSError as e:
    sys.exit(f"Tidak bisa terhubung ke Gmail: {type(e).__name__}")
' || gagal "email belum disimpan, tidak ada yang diubah."
  g services enable secretmanager.googleapis.com
  g secrets describe "$S_SURAT" >/dev/null 2>&1 || g secrets create "$S_SURAT" --replication-policy=user-managed --locations="$REGION" >/dev/null
  versi="$(printf '%s' "$sandi" | gcloud --project="$PROJECT" --quiet secrets versions add "$S_SURAT" --data-file=- --format='value(name)')"
  akun="$(akun_server)"
  g secrets add-iam-policy-binding "$S_SURAT" --member="serviceAccount:$akun" --role=roles/secretmanager.secretAccessor >/dev/null
  g run services update "$LAYANAN" --region="$REGION" --update-env-vars="^;^SURAT_PENGIRIM=$pengirim;SURAT_PENGELOLA=$pengelola;SURAT_ALAMAT_APP=$SITUS" \
    --update-secrets="SURAT_SANDI=$S_SURAT:${versi##*/}" >/dev/null
  curl -fsS --max-time 30 --retry 3 --retry-all-errors "$ALAMAT_APP/google/auth/v1/settings" | grep -qF '"kabar_email":true' || gagal "server belum memakai email. Pendaftaran tetap jalan tanpa email."
  echo "Email pemberitahuan menyala. Cek kotak masuk $pengelola: harus ada email uji."
}

email-mati() {
  g run services update "$LAYANAN" --region="$REGION" --remove-env-vars=SURAT_PENGIRIM,SURAT_PENGELOLA,SURAT_ALAMAT_APP --remove-secrets=SURAT_SANDI >/dev/null
  echo "Email pemberitahuan mati. Pendaftaran dan persetujuan tetap jalan."
}

case "${1:-}" in
  izin|matikan|email-mati) "$1" ;;
  nyalakan|pengelola|email) "$1" "${2:-}" ;;
  *) echo "Pakai: bash deploy/google/gmail.sh izin|nyalakan|pengelola|email|email-mati|matikan"; exit 1 ;;
esac
