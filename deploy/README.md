# Deploy di server sendiri (Docker)

Paket ini menjalankan aplikasi di satu server: backend (port 3000) dan frontend (port 8080) lewat Docker Compose, dengan nginx di depan untuk HTTPS.

## 1. Buat paket dari repo

```bash
git archive --format=tar.gz -o hta.tar.gz main
```

Jangan mengompres folder kerja. Folder kerja bisa ikut membawa `.env.local`, `node_modules`, dan catatan internal.

## 2. Kunci service account Google Cloud

Kunci lama dari project sebelumnya sudah tidak berlaku. Buat kunci baru di project yang sedang dipakai:

```bash
PROJECT=<project-id>
gcloud iam service-accounts create hta-server --project=$PROJECT
for R in roles/aiplatform.user roles/discoveryengine.viewer; do
  gcloud projects add-iam-policy-binding $PROJECT \
    --member=serviceAccount:hta-server@$PROJECT.iam.gserviceaccount.com --role=$R
done
gcloud iam service-accounts keys create sa-key.json \
  --iam-account=hta-server@$PROJECT.iam.gserviceaccount.com
```

Simpan sebagai `secrets/sa-key.json` di server. Jangan dikirim lewat chat atau email, dan jangan masuk ke git.

## 3. Isi berkas env

- `.env` (root, untuk build frontend): salin dari `.env.example`.
  - `VITE_SUPABASE_URL`: URL Supabase, atau `https://<hostname>` bila Supabase diproxy nginx.
  - `VITE_SUPABASE_ANON_KEY`: anon key Supabase.
  - `VITE_VERTEX_PROXY_URL=/api`
  - `VITE_LIVE_BACKEND_URL=` (biarkan kosong supaya percakapan suara lewat `https://<hostname>/api/v1/live` di server ini).
  - `VITE_LIVE_VOICE_ENABLED=false`. Isi `true` hanya bila backend juga `LIVE_VOICE_ENABLED=true`.
- `cloudrun/.env` (backend): salin dari `cloudrun/.env.example`.
  - `GOOGLE_CLOUD_PROJECT`: project yang sama dengan kunci di langkah 2.
  - `ALLOWED_ORIGIN`: alamat persis yang dibuka pengguna, mis. `https://<hostname>`.
  - `ENABLE_MANUAL_FIGURES=true` hanya bila database Supabase yang dipakai memuat tabel dan bucket `manual_figures`.

## 4. Jalankan

```bash
docker compose up -d --build
docker compose ps
curl -s http://127.0.0.1:3000/health
```

Pasang nginx dari `deploy/nginx-server2.conf.example`, ganti `<hostname>` dan `<ip-db>`. `proxy_pass` ke backend ditulis tanpa `/v1`, karena frontend menambahkannya sendiri.

## 5. Cek sesudah jalan

- `https://<hostname>/api/health` → `ok`.
- `curl -s -o /dev/null -w "%{http_code}" -X POST https://<hostname>/api/v1/ask` tanpa login → 401.
- Login, kirim satu pertanyaan, jawaban muncul bertahap.
- `docker compose logs backend | grep -E "boot|kredensial"` → kredensial GCP siap.

## Pembaruan

Buat paket baru (langkah 1), ekstrak di atas folder lama di server (`secrets/`, `.env`, dan `cloudrun/.env` tetap), lalu:

```bash
docker compose up -d --build
```

Image Node dipin `node:24.22.1-alpine`. Saat versi Node baru dirilis, perbarui di `cloudrun/Dockerfile` dan `deploy/Dockerfile.frontend` bersamaan.
