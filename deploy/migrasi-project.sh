#!/usr/bin/env bash
set -euo pipefail

BARU="${1:-}"
LAMA="${LAMA:-project-85bfc388-3106-4361-a9f}"
REGION="${REGION:-asia-southeast1}"
SVC="${SVC:-dash5-vertexai-proxy}"
LANGKAH="${2:-semua}"

if [ -z "$BARU" ]; then
  echo "Pakai: bash deploy/migrasi-project.sh <PROJECT_ID_BARU> [cek|deploy|semua]"
  echo "  cek    = aktifkan API, pasang izin, uji model di project baru (tanpa deploy)"
  echo "  deploy = salin setelan dari project lama lalu deploy ke project baru"
  exit 1
fi
[ -d cloudrun ] || { echo "Jalankan dari repo: cd ~/dash5 && bash deploy/migrasi-project.sh $BARU"; exit 1; }
[ "$BARU" != "$LAMA" ] || { echo "Project baru sama dengan project lama."; exit 1; }

AKUN="$(gcloud config get-value account 2>/dev/null)"
if ! gcloud run services describe "$SVC" --region "$REGION" --project "$LAMA" --format='value(metadata.name)' >/dev/null 2>&1; then
  echo "Akun $AKUN belum bisa membaca service $SVC di project lama $LAMA."
  echo "Buka Cloud Shell dengan akun pemilik project lama, lalu jalankan:"
  echo "  gcloud projects add-iam-policy-binding $LAMA --member=user:$AKUN --role=roles/run.viewer --condition=None"
  echo "Sesudah itu ulangi perintah ini."
  exit 1
fi

NUM="$(gcloud projects describe "$BARU" --format='value(projectNumber)')"
SA="${NUM}-compute@developer.gserviceaccount.com"
echo "Project baru: $BARU (nomor $NUM) | region: $REGION | project lama: $LAMA"

cek() {
  echo
  echo "[1] Billing & API"
  local BILL; BILL="$(gcloud billing projects describe "$BARU" --format='value(billingEnabled)' 2>/dev/null || true)"
  if [ "$BILL" = "False" ]; then
    echo "  BILLING BELUM AKTIF di $BARU — aktifkan dulu di Console → Billing, lalu jalankan ulang."; exit 1
  elif [ "$BILL" != "True" ]; then
    echo "  (status billing tidak terbaca — pastikan billing aktif di Console → Billing)"
  fi
  gcloud services enable aiplatform.googleapis.com run.googleapis.com cloudbuild.googleapis.com \
    artifactregistry.googleapis.com compute.googleapis.com discoveryengine.googleapis.com \
    logging.googleapis.com generativelanguage.googleapis.com --project "$BARU"
  echo "  API aktif"

  echo
  echo "[2] Izin service account $SA"
  for r in roles/aiplatform.user roles/cloudbuild.builds.builder roles/discoveryengine.viewer; do
    gcloud projects add-iam-policy-binding "$BARU" --member="serviceAccount:$SA" --role="$r" --condition=None --quiet >/dev/null
    echo "  $r"
  done

  echo
  echo "[3] Uji model di project baru (semua harus 200)"
  local TOKEN; TOKEN="$(gcloud auth print-access-token)"
  local ENV_LAMA; ENV_LAMA="$(gcloud run services describe "$SVC" --region "$REGION" --project "$LAMA" --format=json 2>/dev/null | python3 -c '
import json, sys
try:
    env = {e["name"]: e.get("value", "") for e in json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env", [])}
except Exception:
    env = {}
print(env.get("VERTEX_MODEL", "gemini-4-hydrogen"), env.get("FALLBACK_MODELS", "gemini-3.7-flash").split(",")[0], env.get("INTENT_MODEL", "gemini-3.5-flash-lite"), env.get("TRANSCRIBE_MODEL", "gemini-3.7-flash"))
')"
  read -r UTAMA CADANGAN INTENT TRANSKRIP <<< "$ENV_LAMA"
  local gagal=0
  uji() {
    local nama="$1" url="$2" body="$3" kode
    kode="$(curl -s -o /tmp/migrasi_uji.json -w '%{http_code}' -X POST -H "Authorization: Bearer $TOKEN" \
      -H "x-goog-user-project: $BARU" -H 'Content-Type: application/json' "$url" -d "$body")"
    if [ "$kode" = "200" ]; then echo "  OK   $nama"; else echo "  GAGAL $nama → HTTP $kode: $(head -c 220 /tmp/migrasi_uji.json | tr '\n' ' ')"; gagal=1; fi
  }
  local G="https://aiplatform.googleapis.com/v1beta1/projects/$BARU/locations/global/publishers/google/models"
  local SATU='{"contents":[{"role":"user","parts":[{"text":"Balas satu kata: OK"}]}],"generationConfig":{"maxOutputTokens":64,"thinkingConfig":{"thinkingLevel":"low"}}}'
  uji "jawaban utama $UTAMA" "$G/$UTAMA:generateContent" "$SATU"
  uji "cadangan $CADANGAN" "$G/$CADANGAN:generateContent" "$SATU"
  uji "intent $INTENT" "$G/$INTENT:generateContent" '{"contents":[{"role":"user","parts":[{"text":"Balas satu kata: OK"}]}],"generationConfig":{"maxOutputTokens":32}}'
  [ "$TRANSKRIP" = "$UTAMA" ] || [ "$TRANSKRIP" = "$CADANGAN" ] || uji "transkrip $TRANSKRIP" "$G/$TRANSKRIP:generateContent" "$SATU"
  uji "embedding cadangan gemini-embedding-001 ($REGION)" \
    "https://$REGION-aiplatform.googleapis.com/v1/projects/$BARU/locations/$REGION/publishers/google/models/gemini-embedding-001:predict" \
    '{"instances":[{"content":"tes koneksi"}]}'
  uji "reranker Google (Ranking API)" \
    "https://discoveryengine.googleapis.com/v1/projects/$BARU/locations/global/rankingConfigs/default_ranking_config:rank" \
    '{"model":"semantic-ranker-fast-004","query":"swing motor","records":[{"id":"1","content":"swing motor relief valve"}]}'
  rm -f /tmp/migrasi_uji.json
  if [ "$gagal" = "1" ]; then
    echo; echo "Ada uji yang gagal. Jangan deploy dulu. 403 = izin/API belum aktif (tunggu 1–2 menit lalu ulang), 404 = model belum tersedia di project ini, 429 = kapasitas penuh (ulang beberapa menit lagi)."
    exit 1
  fi
  echo; echo "Semua uji lolos. Lanjut: bash deploy/migrasi-project.sh $BARU deploy"
}

deploy() {
  echo
  echo "[4] Salin setelan dari $LAMA (isi rahasia tidak ditampilkan)"
  F="$(mktemp)"; chmod 600 "$F"
  G="$(mktemp)"; chmod 600 "$G"
  trap 'rm -f "$F" "$G" "$F.flags"' EXIT
  gcloud run services describe "$SVC" --region "$REGION" --project "$LAMA" --format=json > "$G"

  echo "  GEMINI_API_KEY (embedding utama) sebaiknya dibuat BARU di AI Studio untuk project $BARU."
  echo "  Tempel kunci baru lalu Enter (tidak tampil di layar). Kosongkan untuk tetap memakai kunci lama."
  local KUNCI=""; read -rs KUNCI; echo
  [ -n "$KUNCI" ] && echo "  kunci baru diterima (${#KUNCI} huruf)" || echo "  memakai kunci lama — kunci itu ikut mati kalau project lama dihapus"

  KUNCI="$KUNCI" BARU="$BARU" python3 - "$G" "$F" <<'PY'
import json, os, sys
svc = json.load(open(sys.argv[1]))
tpl = svc["spec"]["template"]
c = tpl["spec"]["containers"][0]
env = {e["name"]: e.get("value", "") for e in c.get("env", []) if "value" in e}
lewat = [e["name"] for e in c.get("env", []) if "value" not in e]
env["GOOGLE_CLOUD_PROJECT"] = os.environ["BARU"]
if os.environ.get("KUNCI"):
    env["GEMINI_API_KEY"] = os.environ["KUNCI"]
dibuang = []
if "VERTEX_API_KEY" in env:
    env.pop("VERTEX_API_KEY"); dibuang.append("VERTEX_API_KEY (terikat project lama; backend memakai service account)")
with open(sys.argv[2], "w") as f:
    for k, v in sorted(env.items()):
        f.write(f"{k}: {json.dumps(v)}\n")
lim = c.get("resources", {}).get("limits", {})
ann = tpl.get("metadata", {}).get("annotations", {})
flags = {
    "memory": lim.get("memory", "1Gi"),
    "cpu": lim.get("cpu", "1"),
    "timeout": str(tpl["spec"].get("timeoutSeconds", 300)),
    "concurrency": str(tpl["spec"].get("containerConcurrency", 80)),
    "min": ann.get("autoscaling.knative.dev/minScale", "1"),
    "max": ann.get("autoscaling.knative.dev/maxScale", "10"),
}
with open(sys.argv[2] + ".flags", "w") as f:
    for k, v in flags.items():
        f.write(f"{k}={v}\n")
print("  disalin:", ", ".join(sorted(env)))
if dibuang: print("  DIBUANG:", "; ".join(dibuang))
if lewat: print("  PERHATIAN, env dari Secret Manager tidak tersalin:", ", ".join(lewat))
print("  ukuran mesin:", ", ".join(f"{k}={v}" for k, v in flags.items()))
PY
  # shellcheck disable=SC1090
  . "$F.flags"; rm -f "$F.flags"

  echo
  echo "[5] Deploy $SVC ke $BARU ($REGION)"
  gcloud run deploy "$SVC" --source=cloudrun --region="$REGION" --project="$BARU" --allow-unauthenticated \
    --env-vars-file="$F" --memory="$memory" --cpu="$cpu" --timeout="$timeout" \
    --concurrency="$concurrency" --min-instances="$min" --max-instances="$max"

  echo
  echo "[6] Cek service baru"
  local URL; URL="$(gcloud run services describe "$SVC" --region "$REGION" --project "$BARU" --format='value(status.url)')"
  echo "  URL baru: $URL"
  echo "  /health      → $(curl -s -m 20 "$URL/health")"
  echo "  /v1/ask anonim → HTTP $(curl -s -m 20 -o /dev/null -w '%{http_code}' -X POST "$URL/v1/ask" -H 'Content-Type: application/json' -d '{}') (harus 401)"
  echo "  /metrics     → $(curl -s -m 20 "$URL/metrics" | head -c 400)"
  echo
  echo "Langkah sesudah ini (manual):"
  echo "  1. Cloudflare → Workers → dash5-proxy → baris 1 worker.js ganti ke: $URL  → Deploy"
  echo "     lalu cek: curl -s https://dash5.my.id/api/health"
  echo "  2. Kirim URL di atas ke Claude: alamat Live voice (vite.config.ts) perlu diganti & di-push"
  echo "  3. Project lama JANGAN dihapus dulu: rollback = kembalikan baris 1 worker.js; server Hexindo masih memakai kunci project lama"
}

case "$LANGKAH" in
  cek) cek ;;
  deploy) deploy ;;
  semua) cek; deploy ;;
  *) echo "Langkah tidak dikenal: $LANGKAH (cek|deploy|semua)"; exit 1 ;;
esac
