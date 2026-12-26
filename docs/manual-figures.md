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

**ZX138MF-5G (15–17 Des 2026):** 1.840 gambar, prefix storage `zx138mf-5g/`, semua ter-embed. Operational Principle
TODAGF0-EN-01 252, Troubleshooting TTDAGF0-EN-01 (rev. 20260803) 242, Brosur Indonesia KS-EN395HMAP-ID 25
(17 foto + 8 halaman), Circuit Diagram TTDAGF0-EN-01 77 (13 lembar + 64 potongan), Parts Catalog PDAGF0-1-3 204 dan
Equipment Components PDAGF0-E1-3 57 gambar urai (grup khusus ZX130/130_WW dilewati), Workshop Manual WDAGF0-EN-00
(rev. 20260722) 700 (gambar khusus ZX130-5G dilewati), Engine Manual Isuzu 4BG1 Tier 2 EDAG-EN-00 283 (bab
troubleshooting/flowchart dilewati), Operator's Manual ENMDAZ-ID1-1 429 (17 Des; teks 148 chunk documents
id 11699–11846). Total 2.269. Extractor: `tools/figures/zx138mf/`.
Model ini masuk default `MANUAL_FIGURES_MODELS`.

**ZX65USB-5A (18–19 Des 2026):** 1.740 gambar, prefix storage `zx65usb-5a/`, sumber OneDrive Manual Files › ZX-5G (and -3)
dan `D:\Alvianur\Catalog\ZX-5G (and -3)`. Parts Catalog unit utama PAFA-1-1 85 + Equipment Components PAFA-E1-1 68 +
Engine Parts Catalog YANMAR 4TNV94L PAFA-EG1-1 20 (format katalog lama: grup = halaman berurutan dengan judul sama;
ilustrasi PAFA-1-1 berupa raster; extractor `extract_parts_old.py`), Circuit Diagram TAFA-EN-01 48 (12 lembar + potongan;
teks PDF berupa outline, label diambil dengan OCR tesseract lalu disaring kosakata manual), Operator's Manual ENMADC-EN1-4
(ZX33U~65USB) 513 (gambar/teks khusus model lain dibuang), Technical Manual TAFA-EN-01 316 (Section 1–3 = OPERATIONAL
PRINCIPLE, 4–5 = TROUBLESHOOTING), Workshop Manual WAFA-EN-00 403, Engine Manual Yanmar TNV DI EWADB-EN-02 287 (salinan
gambar ZX48U-5A — manual yang sama untuk seri 3TNV/4TNV; ZX65USB-5A memakai 4TNV94L; embedding ikut disalin). Teks baru di
`documents`: Operator's Manual 159, Parts Catalog E1 66, Engine Parts Catalog 18 (id 11847–12089) + Parts Catalog PAFA-1-1
180 grup. Extractor: `tools/figures/zx65usb/`. Model ini masuk default `MANUAL_FIGURES_MODELS`.

## Alur

```
PDF ──extract_circuit.py──▶ assets/*.webp + manifest.json + review.html (QA manusia)
     ──upload.py──▶ bucket privat manual-figures + public.manual_figures
/v1/ask ──analyzeFigureIntent (flash-lite)──▶ RPC match_manual_figures (paralel dengan RAG) ──selectFigures──▶ SSE ev:figures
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

## Aturan pemilihan (`cloudrun/src/intent.ts` + `cloudrun/src/figures.ts`)

1. **Maksud teknisi dibaca model kecil** (`analyzeFigureIntent`, `INTENT_MODEL` flash-lite, jalan paralel dengan RAG).
   Model membaca pesan dan 4 pesan terakhir, lalu mengeluarkan JSON:
   - `show`: `explicit` (minta lihat/letak/urai), `helpful` (gambar jelas membantu), atau `none` (harga, angka, sapaan).
   - `purpose`: letak, cara_kerja, wiring, konektor, bongkar, rakit, lepas_pasang, urai, tes, troubleshooting,
     foto_unit, spesifikasi, perawatan, pengoperasian, umum.
   - `component`: istilah Inggris manual. "X + Y" untuk jalur dua komponen.
   - `system`: hidrolik/listrik. Juga `partNumbers` dan `optional`.

   Salah ketik ("gmbat", "kitimkn"), singkatan, dan susulan ("gambarnya kirim", "maksudnya plate valve") ditangani
   model ini. LLM gagal → `intentCadangan` (regex sederhana, hanya permintaan gambar yang jelas).
2. **Tujuan menentukan sumber** (`bobotSumber`):
   - letak → gambar letak komponen (OP Component Layout).
   - cara_kerja → prinsip kerja (OP).
   - wiring → Circuit Diagram; konektor → konektor Circuit Diagram.
   - bongkar/rakit/lepas_pasang → Workshop dengan judul Disassembly/Assembly/Removal.
   - urai → Parts Catalog exploded.
   - tes/troubleshooting → Troubleshooting (alur diagnosa didahulukan untuk keluhan, uji komponen untuk tes).
   - foto_unit → galeri foto brosur; spesifikasi → halaman spesifikasi brosur/Operator Manual.
   - perawatan/pengoperasian → Operator Manual.

   Sumber yang salah untuk tujuannya ditolak, misalnya Operator Manual untuk wiring, atau foto untuk cara kerja.
   Gambar layout hanya untuk tujuan letak. Gambar varian unit lain (ZX210K) tidak dipakai.
3. **Komponen harus cocok:** semua kata `component` ada di judul/kata kunci (atau legenda gambar urai), atau
   ≥ 66% kata dengan semua kata khas, atau cosine ≥ 0,72. PN cocok → +10. Ke RPC hanya dikirim kata khas + frasa
   utuh. Kata umum seperti "valve" tidak dikirim sebagai kata tunggal, karena 30 slot akan terisi gambar control valve.
4. **Jumlah:** `explicit` maks 2 gambar, `helpful` 1 gambar. Gambar tambahan (`suggestions`, maks 3, tanpa judul
   kembar) juga DITAMPILKAN sebagai gambar (tidak ada chip lagi). **Lembar penuh Circuit Diagram hanya kalau diminta**
   (`fullSheet`: "diagram hidrolik lengkap", "full circuit", "skema keseluruhan") — tidak ditambahkan otomatis dan
   bukan pengganti saat gambar komponen tidak ada. Diminta tapi tidak ada → kandidat dari judul section RAG
   (`intentDariRag`), kalau tetap kosong model diminta jujur bahwa gambarnya belum tersedia. PN di
   > 2 assy tanpa nama komponen → model diminta menanyakan nama komponennya.
5. **Posisi di layar** (`src/lib/figurePlacement.ts`): jawaban dipecah per blok (paragraf/daftar/tabel; blok kode utuh),
   tiap gambar diletakkan sesudah blok yang paling banyak menyebut kata judul gambarnya (gambar "langkah N" → blok
   berisi langkah N; judul heading tidak dipisah dari isinya). Tidak cocok / galeri foto → di akhir. Kartu hanya
   judul; sumber (kategori · dokumen · halaman · kode) tampil di layar detail saat gambar diketuk. Model diminta
   menyebut nama komponen gambar di kalimat yang membahasnya agar penempatan tepat.
6. **Ke model dan ke layar:**
   - Gambar `explicit` dikabarkan ke model lewat `figurePromptNote` (judul, legenda, baris PN).
   - Gambar `helpful` tidak dikabarkan. Sesudah jawaban selesai, gambar itu hanya ditempel kalau kata judulnya muncul
     di jawaban (`saringDenganJawaban`).
   - Diminta tapi gambar belum siap saat model mulai menulis → model diberi tahu gambar akan menyusul.
7. TTFT tidak tertahan: prompt hanya menunggu `MANUAL_FIGURES_GRACE_MS` (250 ms) sesudah RAG siap. Timeout lookup
   `MANUAL_FIGURES_TIMEOUT_MS` (1500 ms). Log: `[figures] explicit/letak komponen="starter relay" …`.
   Telemetri: `figureTrigger` = `show:purpose:jumlah[:katalogN]`.
   RPC dipanggil paralel tanpa embedding: kata + tag tujuan, kata tanpa tag, dan frasa saja ("cab glass") — tag
   "gambar urai" & kata umum ("cab") memenuhi 30 slot kalau dikirim sendirian. Embedding (0,7 dtk hangat, 2,9 dtk
   dingin → dulu sering timeout) hanya dipakai di percobaan kedua bila kata-kata tidak menghasilkan gambar.
8. **Gambar urai ikut chunk Parts Catalog** (`petaGambarKatalog` → `pilihGambarKatalog`): setiap chunk
   `Kategori: PARTS CATALOG` di data jawaban dipetakan ke gambar urai (`kind=exploded`) lewat judul section
   (sama persis / sama sesudah buang `(WITH …)`, `<K>`, `(OPT)`) + PN bersama; tanpa judul cocok wajib ≥ 5 PN sama
   dan ≥ 60% PN chunk. Sesudah jawaban selesai, gambar dikirim untuk chunk yang PN-nya dikutip jawaban (halaman yang
   memuat PN itu, gambar sama di 2 katalog cukup satu, chunk yang PN kutipannya sudah tercakup dilewati), maks 4,
   walau teknisi tidak minta gambar. Model diberi tahu section yang punya gambar urai → tidak menulis "gambar belum
   ketemu". Gambar urai tebakan RPC diganti gambar dari chunk ini; gambar sumber lain (OP/Workshop) tetap.
   Cakupan ZX200-5G: 198 dari 332 chunk katalog punya gambar urai; 134 belum (mis. CAB (1)–(6) kaca kabin, BOOM,
   TRACK LINK, bucket, guard, cover) — perlu ingest halaman Parts Catalog yang belum masuk.
9. Diuji dengan RPC asli (22 kasus produksi 17–18 Nov, termasuk salah ketik dan susulan): 22/22 tepat sasaran.
   Kasus yang belum ada gambarnya di data: penampang anti-drift valve.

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
ENABLE_MANUAL_FIGURES=true  MANUAL_FIGURES_MODELS=ZX200-5G,ZX48U-5A,ZX138MF-5G,ZX65USB-5A  MANUAL_FIGURES_AUTO_ON_PN=false
```

Rollback: `ENABLE_MANUAL_FIGURES=false`. Untuk satu gambar yang salah: `update manual_figures set enabled=false
where storage_path=…`. Jangan dihapus, karena riwayat chat masih merujuknya.

## Uji

- `cd cloudrun && npm test`: suite *Gambar manual* (intent LLM, tujuan → sumber dgn fixture 7 dokumen, kasus produksi, PN ambigu,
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
- Parts Catalog: `tools/figures/extract_parts.py`, jalankan per katalog. Tabel parts belum masuk teks `documents`.
