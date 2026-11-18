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
   - PN cocok di ≤ 2 **grup assy** (halaman 1/2 & 2/2 gambar urai = satu grup);
   - **semua** kata komponen ada di judul/kata kunci (satu kata boleh hilang hanya kalau kalimatnya panjang
     dan ada frasa dua kata yang cocok);
   - cosine ≥ 0,62 dan ada kecocokan leksikal (hanya kalau embedding diisi).
4. Gambar urai (`exploded`, Parts Catalog) mendapat +4 kalau konteksnya sparepart (PN, seal kit, o-ring, katalog,
   urai). Kalau tidak, −4 dan hanya ditawarkan lewat `more[0]`. Kata yang bukan nama assy ("sleeve") dicocokkan ke
   satu baris legenda. Baris legenda yang cocok dengan PN/nama dikirim ke LLM (`items`) beserta nomor item.
   PN 6 digit hanya dikenali kalau ada kata part/PN/nomor/kode.
5. Workshop Manual hanya diutamakan untuk pertanyaan prosedur (bongkar/rakit/lepas/pasang). Jenis prosedur
   memilih judul "Disassembly / Assembly / Removal and Installation of …". Troubleshooting mendapat +3 untuk
   tes/ukur/setel/kode error. Backend mengirim penanda `#workshop`/`#troubleshooting` ke RPC (migration d).
6. Foto brosur (`kind='photo'`) +5 untuk "foto/penampakan/tampak …". Halaman spesifikasi brosur +8 untuk pertanyaan
   spesifikasi/dimensi/working range/lifting. Operator's Manual +3 untuk perawatan berkala dan +2 untuk
   pengoperasian; skema rangkaian −2 untuk perawatan berkala. Penanda RPC: `#foto`, `#operator` (migration e).
7. Kalau PN muncul di > 2 grup, tidak ada yang ditampilkan dan LLM diminta menanyakan nama komponennya.
   Permintaan exploded view juga tidak dijawab dengan simbol skematik.
5. Maksimal 2 gambar. Versi Standard/Optional dari komponen yang sama dihitung satu. Kandidat setara yang tidak
   tampil disebut ke LLM ("bisa diminta").
6. LLM mendapat catatan ringkas berisi judul dan halaman, larangan menulis URL, dan peringatan bahwa skema
   ≠ letak fisik. Kalau user minta gambar tapi tidak ada, LLM diminta mengatakannya terus terang.
7. TTFT tidak tertahan. Lookup jalan paralel dengan RAG. Setelah RAG siap, prompt hanya menunggu
   `MANUAL_FIGURES_GRACE_MS` (250 ms). Kalau lewat, jawaban jalan tanpa catatan gambar, dan gambar tetap
   ditempel setelah stream selesai (timeout lookup `MANUAL_FIGURES_TIMEOUT_MS`, 1500 ms).
8. **Salah ketik dan singkatan** dibetulkan sebelum semua pencocokan (`normalisasiKetik`). Caranya: jarak huruf ≤ 1
   atau kerangka konsonan yang sama/selisih 1 terhadap kata perintah. Contoh: gmbat/gambat/gmbr → gambar,
   kitimkn → kirimkan, sy → saya, mksud → maksud, sklian → sekalian, dara → data, pemasanagn → pemasangan.
   Istilah teknis dan kata biasa (kiri, crank, plate, lever, kit, seal, …) dijaga agar tidak ikut berubah.
9. **Susulan pendek mewarisi konteks** pertanyaan sebelumnya (≤ 6 kata, bukan keluhan):
   - Istilah generik saja ("pinnya di kabelnya") → komponen diambil dari pertanyaan lalu.
   - Klarifikasi ("Plate valve maksudnya") → niat (pemasangan/cara kerja/…) dan istilah lama ikut.
   - Niat milik pertanyaan sekarang (letak, cara kerja, prosedur, …) tidak ditimpa.
   - Susulan gambar ("Gmbatny kirim") memakai rencana pertanyaan sumber yang sudah mewarisi konteks. Kalau
     istilah dari pertanyaan tidak menghasilkan gambar, istilah dari jawaban AI sebelumnya dicoba (`alt`).
10. **Gambar mengikuti konteks jawaban** (`sesuaikanKonteks`, `cloudrun/src/orchestrator.ts`):
    - Sebelum jawaban ditulis, kandidat dinilai ulang dengan judul section data manual yang dipakai (bobot kecil,
      hanya pemecah seri).
    - Sesudah jawaban selesai, gambar **otomatis** wajib punya kata judul yang muncul di jawaban; kalau tidak,
      gambarnya tidak ditempel. Gambar otomatis tidak lagi dikabarkan ke model sebelumnya, supaya jawaban tidak
      menyebut "lihat gambar" untuk gambar yang batal.
    - Gambar yang sudah dikabarkan ke model (permintaan eksplisit) tidak diganti; hanya chip-nya yang diselaraskan.
    - Chip yang tidak nyambung dengan pertanyaan, data, maupun jawaban dibuang. Chip satu prosedur yang sama
      (langkah 7/11/17) hanya muncul sekali.
11. **Kesesuaian sumber dengan niat** (`tidakSesuaiNiat`):
    - Konektor/wiring → tanpa Operator Manual dan Brosur.
    - Foto hanya kalau diminta foto, atau untuk perawatan/spesifikasi.
    - Keluhan otomatis → hanya Troubleshooting, Operational Principle, dan Circuit Diagram.
    - Cara kerja/wiring → Operator Manual −3.
    - Gambar varian unit lain (mis. ZX210K) tidak ditawarkan untuk ZX200-5G.
    - Chip wajib memuat semua kata inti; kata posisi kiri/kanan dikecualikan.
    - "gambar urai" tidak ditambahkan ke RPC kalau teknisi juga minta fungsi/letak/prosedur/tes.
    - Replay 82 pertanyaan produksi 17–18 Nov: permintaan gambar tanpa hasil 5 → 1. Yang tersisa, "cara kerja arm
      anti drift", memang tidak punya gambar penampang di data.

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
- Parts Catalog: `tools/figures/extract_parts.py`, jalankan per katalog. Tabel parts belum masuk teks `documents`.
