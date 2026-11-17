# Gambar manual (manual figures)

Menampilkan potongan gambar **resmi** dari manual (PDF asli, dirender ulang tanpa diubah) di bawah jawaban.
Gambar tidak pernah dibuat model generatif, dan LLM tidak pernah menulis URL/markdown gambar. Backend memilih
gambar secara deterministik. Kalau tidak yakin, tidak ada gambar yang ditampilkan.

Pilot: `ZX200-5G` Circuit Diagram (TTDCD-EN-01, 11 halaman). Hasilnya 161 gambar (8,3 MB):

| Jenis | Jumlah | Isi |
|---|---|---|
| `sheet` | 11 | lembar penuh per halaman (maks. 3200 px) |
| `component` | 64 | crop di sekitar komponen: label `#PN` di skema kelistrikan dan simbol di skema hidrolik |
| `connector` | 67 | satu sel connector chart per konektor (pin, housing, PN konektor) |
| `tile` | 19 | potongan harness A1 (cab & engine harness) |

## Alur

```
PDF ──extract_circuit.py──▶ assets/*.webp + manifest.json + review.html (QA manusia)
     ──upload.py──▶ bucket privat manual-figures + public.manual_figures
/v1/ask ──planFigureQuery──▶ RPC match_manual_figures (paralel dengan RAG) ──selectFigures──▶ SSE ev:figures
frontend ──supabase.storage.download(storagePath)──▶ Cache Storage ──▶ FigureStrip / lightbox zoom
```

- **Penyimpanan:** chat dan bookmark hanya menyimpan referensi (`id`, `storagePath`, judul, halaman, ukuran,
  `focus`). Tidak pernah signed URL (kedaluwarsa) atau base64.
- **Akses:** RLS `manual_figures` dan `storage.objects` memakai syarat yang sama dengan `documents`.
  Migration memakai `dash5_private.is_document_reader()` kalau fungsi itu sudah ada. Kalau belum, memakai
  `auth.email() is not null`, sama seperti `documents` hari ini. Setelah `20261009` diterapkan, jalankan ulang
  `20261117_manual_figures.sql`.
- **Index vektor:** tidak ada index ANN. Cara ini sama dengan `documents`, yang HNSW-nya sudah di-rollback
  10 Agustus 2026. Kolom `embedding` boleh kosong, dan pilot memakai pencocokan judul/kata kunci/PN.
- **Sorotan komponen** (`focus`) adalah overlay CSS di lightbox, dan gambar aslinya tidak diubah.

## Aturan pemilihan (`cloudrun/src/figures.ts`)

1. Lookup hanya jalan kalau ada niat visual: `gambar`, `skema`, `diagram`, `wiring`, `pinout`, `letak`,
   `posisi`, … atau susulan seperti "ada gambarnya?". Susulan memakai istilah dari pertanyaan user sebelumnya.
   PN tanpa kata visual hanya memicu lookup kalau `MANUAL_FIGURES_AUTO_ON_PN=true`.
2. Lookup dilewati untuk Live Voice, foto, rute casual, dan model di luar `MANUAL_FIGURES_MODELS`.
3. Gambar diterima kalau salah satu syarat ini terpenuhi:
   - PN cocok di ≤ 2 gambar;
   - **semua** kata komponen ada di judul/kata kunci (satu kata boleh hilang hanya kalau kalimatnya panjang
     dan ada frasa dua kata yang cocok);
   - cosine ≥ 0,62 dan ada kecocokan leksikal (hanya kalau embedding diisi).
4. Kalau PN muncul di > 2 gambar, tidak ada yang ditampilkan dan LLM diminta menanyakan nama komponennya.
   Permintaan exploded view juga tidak dijawab dengan simbol skematik.
5. Maksimal 2 gambar. Versi Standard/Optional dari komponen yang sama dihitung satu. Kandidat setara yang tidak
   tampil disebut ke LLM ("bisa diminta").
6. LLM mendapat catatan ringkas berisi judul dan halaman, larangan menulis URL, dan peringatan bahwa skema
   ≠ letak fisik. Kalau user minta gambar tapi tidak ada, LLM diminta mengatakannya terus terang.
7. **Tombol gambar (chip)** di bawah jawaban, maksimal 3 (`FigureChips`, SSE `figures.suggestions`, disimpan
   di pesan sebagai `figureSuggestions`). Isinya: kandidat setara yang tidak tampil, gambar yang cocok sebagian
   (kata khas ada di judul utama + jenis komponen yang ditanya juga ada; mis. "travel kiri lambat" → Motor
   Travel Standard), dan lembar penuh diagram hidrolik/kelistrikan kalau pertanyaannya jelas hidrolik atau listrik.
   Varian Optional hanya kalau ditanya. Pertanyaan harga/PN dan berat/kapasitas tidak memicu gambar atau chip.
   Mengetuk chip membuka lightbox yang sama. AI diberi tahu ada tombol, jadi tidak bilang "gambar tidak tersedia".
   Chip bergaya netral (garis tipis, tanpa warna aksen). Label kembar (judul sama, beda kode gambar) hanya tampil sekali.
   Pertanyaan part number ("parts number", "part numberny") juga tidak memicu gambar.
9. **Dua sumber gambar.** Selain Circuit Diagram ada Operational Principle ZX200-5G (TODCD-EN-00, 298 gambar letak
   komponen, penampang, dan cara kerja). RPC mengambil 30 kandidat, supaya satu dokumen tidak menutup dokumen lain.
   Gambar OP diprioritaskan menurut jenis pertanyaan:
   - Pertanyaan letak/lokasi/posisi mengutamakan gambar `Component Layout`.
   - Pertanyaan cara kerja/fungsi/penampang mengutamakan gambar OP non-layout.
   - Pertanyaan wiring/konektor/pin/rangkaian mengutamakan Circuit Diagram.
   - Diagram logika `(Control System)` tidak menjadi chip untuk keluhan.
8. TTFT tidak tertahan. Lookup jalan paralel dengan RAG. Setelah RAG siap, prompt hanya menunggu
   `MANUAL_FIGURES_GRACE_MS` (250 ms). Kalau lewat, jawaban jalan tanpa catatan gambar, dan gambar tetap
   ditempel setelah stream selesai (timeout lookup `MANUAL_FIGURES_TIMEOUT_MS`, 1500 ms).

## Menjalankan

```bash
# 1. Ekstraksi + QA (buka review.html, cek 100% sebelum unggah)
pip install pymupdf pillow
python3 -I tools/figures/extract_circuit.py --pdf ZX200-5G_Circuit_Diagram.pdf --model ZX200-5G \
  --doc-code TTDCD-EN-01 --out out/zx200-5g-circuit

# 2. Migration (SQL Editor / sbmigrate.py): supabase/migrations/20261117_manual_figures.sql

# 3. Unggah (service_role key hanya di laptop, lihat docstring upload.py untuk PowerShell)
python tools/figures/upload.py --out out/zx200-5g-circuit --dry-run
python tools/figures/upload.py --out out/zx200-5g-circuit

# 4. Cloud Run env (canary)
ENABLE_MANUAL_FIGURES=true  MANUAL_FIGURES_MODELS=ZX200-5G  MANUAL_FIGURES_AUTO_ON_PN=false
# MANUAL_FIGURES_AUTO (bawaan nyala): pertanyaan teknis yang menyebut komponen bergambar dapat 1 gambar walau tanpa kata gambar; =false mematikan
```

Rollback: `ENABLE_MANUAL_FIGURES=false`. Untuk satu gambar yang salah: `update manual_figures set enabled=false
where storage_path=…`. Jangan dihapus, karena riwayat chat masih merujuknya.

## Uji

- `cd cloudrun && npm test`: suite *Gambar manual* (48 cek: intent, golden query, nol-gambar, PN ambigu,
  timeout, integrasi orkestrator) dan *SSE ev:figures* (urutan frame, Live Voice mati, canary model).
- `node supabase/tests/manual_figures.pglite.mjs <manifest.json>`: migration diuji di Postgres WASM (PGlite +
  pgvector + pg_trgm). Mencakup jalan 2×, RLS anon/tanpa email, bucket privat, isolasi model, PN
  dinormalisasi, dan golden RPC. Butuh `npm i @electric-sql/pglite` di folder kerja sementara.
- Frontend: `npm test`, `npx tsc --noEmit`, `npx eslint .`.

## Telemetri

Baris log `[ask] … figs=explicit:1` dan `[figures] trigger=… kandidat=… tampil=… reason=…`. Di `usage_logs`,
`tools_used` berisi `figures:<trigger>:<jumlah>`, dan nilainya berakhiran `:late` kalau gambar datang setelah
prompt. Feedback 👎 bisa dikaitkan ke gambar lewat `chat_sessions.messages[].figures[].id`.

## Batasan pilot

- Bookmark remote (`bookmarks`) belum menyimpan `figures`. Gambar bookmark disimpan lokal (localStorage +
  Cache Storage) dan dipertahankan saat sinkron. Perangkat lain hanya menerima teksnya.
- Logout menghapus cache gambar. Setelah login lagi, gambar bookmark diunduh ulang saat online.
- Tombol simpan/share gambar sengaja tidak dibuat (risiko gambar manual keluar dari aplikasi).
- Parts Catalog (exploded view + tabel callout) butuh extractor sendiri (`kind = 'exploded'`).
