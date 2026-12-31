# Pack Hermes — Diagnosis 429 Gemini Helium di Vertex AI (dash5)

Dibuat 31 Des 2026 oleh Kurama (Muse) atas permintaan Alvianur. Diagnosis dari baca kode
`cloudrun/server/upstream.js` + `cloudrun/src/vertex.ts` di main (55943b4, 30 Des 2026)
dan status Vertex AI Standard PayGo per akhir Des 2026.

## Ringkasan masalah

`gemini-helium` di Vertex kena HTTP 429 terus. Di Standard PayGo, 429 artinya shared
capacity pool lagi contention / kena acceleration limit — bukan kuota tetap habis.
Tiga tersangka, urut probabilitas:

1. **Routing**: `modelBase()` mengarahkan `gemini-4-*` ke multi-region `us`
   (GEMINI4_LOCATION, default `us`), tapi `gemini-helium` jatuh ke `global`.
   Jalur `heliumStream()` yang nyoba `us` dulu cuma aktif kalau
   `VERTEX_PRIORITY=on` DAN `VERTEX_MODEL` persis `gemini-helium` DAN stream.
   Kalau salah satu env tidak terpasang di production, Helium nembak global
   tanpa priority — jalur yang di komentar test sendiri disebut
   "global 429 untuk project kecil".
2. **Tier project**: tier Standard PayGo dari belanja 30 hari (Tier 1 = $10–$250).
   Kalau belanja 30 hari di bawah lantai Tier 1 dan jatuh ke Tier 0,
   model kelas Gemini 4/Helium 429 terus bahkan 1 RPM.
3. **Acceleration limit + hedging**: Helium baru rilis 18 Des 2026, pool paling
   panas; pindah traffic sekaligus memicu 429. `fetchAntiMacet` mengirim
   request duplikat paralel saat stall (stream maxParallel=2) — menambah burst.
   Stream juga tidak punya retry 429 (loop backoff hanya non-stream):
   us 429 → global 429 → langsung fallback 3.8 Flash.

## Langkah cek (read-only dulu, jangan ubah apa pun sebelum lapor)

1. Env production Cloud Run service backend: nilai `VERTEX_MODEL`,
   `VERTEX_PRIORITY`, `GEMINI4_LOCATION`, `FALLBACK_MODELS`, `GEMINI_PROVIDER`.
   (Jangan tampilkan nilai secret/API key apa pun di laporan.)
2. Log Cloud Run 24 jam terakhir: cari baris `[helium] rid=... location=... status=...`.
   - Tidak ada baris sama sekali → jalur priority/us tidak aktif (tersangka 1).
   - Ada, `us` 429 lalu `global` 429 → tersangka 2/3.
   Hitung juga rasio 429 Helium vs request Helium total, dan berapa yang
   akhirnya fallback ke 3.8 Flash (`fallbackSebab: '429'`).
3. Tier project di console Agent Platform (dashboard) + belanja 30 hari terakhir.
4. Apakah ada request Helium yang pernah sukses 200 di production? Kapan terakhir?

## Fix yang diusulkan (kerjakan hanya setelah Alvianur setuju)

1. Routing: perlakukan `gemini-helium` seperti `gemini-4-*` — default multi-region
   `us` tanpa syarat priority. (Harga us +10%: $1,65/$8,25 — tabel HARGA_MODEL
   di vertex.ts sudah menghitungnya.)
2. Stream: tambah retry 429 maksimal 2x, backoff + jitter (mis. 1s, 3s),
   sebelum fallback model.
3. Matikan hedging duplikat khusus Helium selama ramp; naikkan traffic
   bertahap (25% → 50% → 100%) beberapa hari, jangan sekaligus.
4. Kalau Tier 0: berhenti utak-atik kode; laporkan, perlu verifikasi
   billing/belanja atau support case ke Google.

## Guardrail

- Audit-first: baca dan laporkan dulu, jangan deploy/redeploy tanpa persetujuan
  Alvianur.
- Jangan tampilkan secret, API key, atau token di laporan/commit.
- Jangan ubah fallback chain yang melindungi teknisi (3.8 Flash) selama diagnosis.
- Laporan per langkah: env (tanpa secret), hitungan log, tier, kesimpulan
  tersangka mana yang terbukti.
