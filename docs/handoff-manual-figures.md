# Handoff: Gambar Manual (manual_figures) untuk Claude Code

> Ringkasan untuk sesi Claude Code berikutnya. Baca ini dulu, lalu `docs/manual-figures.md` untuk runbook lengkap.
> Status per **17 Nov 2026, 22:00 WIB** (lihat bagian Update di bawah TL;DR).

## TL;DR

Fitur yang menampilkan **gambar resmi dari manual** (crop PDF asli, WebP) di bawah jawaban Dash⁵. Gambar tidak
pernah dibuat model generatif, dan LLM tidak pernah menulis URL gambar. Backend memilih secara deterministik,
dan kalau ragu, tidak ada gambar yang ditampilkan.
Pilot: **ZX200-5G Circuit Diagram (TTDCD-EN-01)** dengan 161 gambar.

| Item | Status |
|---|---|
| Kode (backend + frontend + tools + tes) | ✅ branch `feat/manual-figures`, commit `b6b2c03`, sudah di-push, belum ada PR |
| Migration `20261117_manual_figures.sql` | ✅ **sudah diterapkan** ke Supabase live `ipoxxshvtkragylisogv` (nama migration: `manual_figures`) |
| Verifikasi live (RLS, RPC, isolasi model) | ✅ lolos, data uji di-rollback, tabel kosong |
| Aset WebP di bucket `manual-figures` | ✅ 161 file (8,3 MB), hash cocok, anon ditolak |
| Baris `public.manual_figures` | ✅ 161 baris aktif (64 component, 67 connector, 11 sheet, 19 tile), tidak ada baris tanpa file |
| Cloud Run flag `ENABLE_MANUAL_FIGURES` | ⏳ belum di-set, default **mati** |
| QA visual 161 crop (`review.html`) | ⏳ menunggu review Alvian (gambar salah → `enabled=false`) |

## Update 17 Nov 2026 15:40 — Operational Principle ZX200-5G

- Sumber: Technical Manual Operational Principle ZX200-5G (TODCD-EN-00), 354 halaman → **298 gambar** dari 228
  halaman (265 berkode TDCD/T1V1/…, 114 berwarna, 267 dengan legenda callout). Extractor: `tools/figures/extract_manual.py`.
- Live: migration `manual_figures_legend` (kolom `legend` + RPC baru) **sudah diterapkan**; 298 aset + 298 baris aktif.
  Total live: 459 gambar (161 Circuit Diagram + 298 Operational Principle).
- Catatan: 36 baris Circuit Diagram diperkaya kata kuncinya (mis. "anti drift", "holding valve") pada 17 Nov 11:49
  di luar sesi ini. Dipertahankan.
- Pemilihan baru: "cara kerja/prinsip" → gambar prinsip kerja dulu; "letak/dimana" → gambar Component Layout
  (letak fisik); slot kedua diutamakan dari sumber lain; layout hanya cocok dalam satu entri komponen.

## Update 17 Nov 2026 17:30 — Parts Catalog Equipment Components ZX200-5G (PDCD-E1-1)

- Sumber: Parts Catalog inner PDCD-E1-1 (109 halaman). Hasilnya **43 gambar urai** (`kind='exploded'`,
  kategori `PARTS CATALOG`) dari 36 grup assy, 7,4 MB, 694 PN unik. Extractor: `tools/figures/extract_parts.py`.
  - Halaman gambar (kode `001`, `005A/005B`) dipasangkan dengan tabel sesudahnya.
  - Judul sama tetapi nomor beda (regulator `007` vs `009`) dihitung sebagai grup berbeda.
  - `part_numbers` = semua PN dan PN pengganti di tabel grup.
  - `legend` = `item NAMA (PN) ×qty [kit] → ganti PN` (≤ 2000 karakter, utuh).
- Live: migration `manual_figures_legend_full` dan `manual_figures_prefer_exploded` (file
  `20261117c_manual_figures_legend_full.sql`) sudah diterapkan. Isinya: RPC mengembalikan legenda utuh, dan istilah
  `'gambar urai'` mendahulukan baris exploded. Ada 43 aset dan 43 baris aktif.
  **Total live: 502 gambar, 32 MB** (161 Circuit + 298 OP + 43 Parts Catalog).
- Aturan baru di `figures.ts`:
  - Ambiguitas PN dihitung per **grup assy** (judul tanpa ` — gambar urai…`): halaman 1/2 & 2/2 = satu grup.
    PN di ≤ 2 grup → tampil; lebih dari itu → `pn_ambiguous`.
  - Hint `parts` (PN, sparepart, seal kit, o-ring, katalog, urai) → gambar urai +4. Tanpa hint ini gambar urai
    −4 dan hanya ditawarkan lewat `more[0]` ke LLM, sehingga tidak menyerobot skema/prinsip kerja.
  - Kata yang bukan nama assy ("sleeve", "seal kit", "o-ring") dicocokkan ke **satu baris legenda**. Baris yang
    cocok dengan PN/nama dikirim ke LLM sebagai `items` ("04-02 SLEEVE (4179155)"), supaya jawaban menyebut
    nomor item di gambar.
  - PN 6 digit (`957366`) hanya dikenali kalau ada kata part/PN/nomor/kode.
  - Saat konteks parts, backend menambah istilah `gambar urai` ke RPC.
- Verifikasi live (RPC asli + `selectFigures`):
  | Pertanyaan | Hasil |
  |---|---|
  | "gambar part 4179155" | REGULATOR;PUMP hal. 007 & 009, item 04-02 SLEEVE |
  | "gambar part 957366" | `pn_ambiguous` (8 assy) |
  | "gambar seal kit silinder bucket" | CYL.;BUCKET + `100 KIT;SEAL (YA00001392)` |
  | "gambar urai control valve" | VALVE;CONTROL 1/5 & 2/5 |
  | "gambar regulator pompa" | tetap skema + prinsip kerja, gambar urai ditawarkan |
- Belum: tabel parts inner belum masuk teks `documents` (butuh embedding Gemini). Untuk sementara, PN/nama part
  hanya terjawab lewat legenda gambar urai saat teknisi minta gambar.

## Update 17 Nov 2026 21:00: Troubleshooting (TTDCD-EN-00) & Workshop Manual (WDCD-EN-00) ZX200-5G

- **Troubleshooting**: 226 gambar (5,1 MB) dari 146 halaman.
  - Isinya: tes performa & tes komponen, cara ukur/setel, layar service menu monitor, Troubleshooting A/B, AC.
  - Group "Component Layout" sengaja dilewati (`--skip-groups`) karena sudah ada di Operational Principle.
  - Kode error masuk kata kunci (`11200`, `fault code 11200`, `kode error 11200`). Rentang "11000 to 11002" diurai.
- **Workshop Manual**: 636 gambar (27 MB) dari 332 halaman.
  - Judul = topik daftar isi + sub-judul + **langkah bernomor yang digambarkan**, contoh: "Disassembly of Swing
    Device — langkah 24: Place the special tool (ST 1460) …".
  - Kata kunci prosedur: bongkar/perakitan/lepas pasang. Special tool (`ST 1460`) ikut jadi kata kunci.
- Extractor: `extract_manual.py` mendapat beberapa opsi baru:
  - `--steps`: langkah bernomor di kolom yang sama di atas gambar, lalu kolom kiri, lalu halaman sebelumnya.
  - `--clean-heads`: membuang judul bold yang sebenarnya catatan ("Bleed air … (Refer to …)", "… weight: 42 kg").
  - Halaman Safety/Introduction dilewati, dan kode `W…` dikenali.
  - Alias umum ditambahkan, mis. cylinder → silinder, tank → tangki, cab → kabin.
- Live: migration `manual_figures_priority` (file `20261117d_manual_figures_priority.sql`) sudah diterapkan.
  RPC memakai urutan `prio`:
  - Penanda `#workshop`/`#troubleshooting` dari backend mendahulukan kategori masing-masing.
  - Tanpa `#workshop`, baris Workshop ditaruh paling belakang supaya ±640 gambar langkah tidak mendesak skema &
    prinsip kerja.
- `figures.ts`:
  - Hint `procedure` + `procType` (bongkar → Disassembly, rakit/pasang kembali → Assembly, lepas/copot/pasang →
    Removal and Installation), serta hint `test` & `fault`.
  - "cara bongkar/lepas/ukur/setel …" memicu lookup walau tanpa kata "gambar".
  - Tanpa konteks prosedur, gambar Workshop mendapat −3, tidak jadi pelengkap, dan hanya ditawarkan (`more`).
  - `rpcTerms()` menambah penanda + kata jenis prosedur.
- Total live: **1.364 gambar** (161 Circuit, 298 OP, 43 Parts Catalog, 226 Troubleshooting, 636 Workshop).

## Update 17 Nov 2026 21:40: Operator's Manual (ENMDCD-1-1) & brosur ZAXIS 200 (KS-EN1)

- **Operator's Manual**: 495 gambar (12 MB).
  - Isinya: layar monitor & menu, tombol/switch, pengoperasian, transport/towing, perawatan berkala (titik grease,
    ganti filter, drain), spesifikasi.
  - Manual ini multi-model, jadi gambar ZX330/350 dibuang (`--skip-title`). Bab Safety & Index juga dilewati
    (`--skip-sections`).
  - Kode `M…` (`MDAA-01-001EN`) & nomor halaman `1-62` dikenali. Judul halaman sebelumnya tidak terbawa ke bab baru.
- **Brosur**: `tools/figures/extract_brochure.py`, kategori `BROCHURE`.
  - **34 foto asli** (`kind='photo'`). Diambil dari piksel foto yang tertanam (xref), bukan screenshot halaman,
    jadi tanpa teks yang menimpa. Resolusi asli sampai 2200 px, WebP berwarna q90. Foto sepia dekoratif dibuang
    otomatis.
  - **25 halaman** (`kind='sheet'`, satu per halaman A4 dari spread): spesifikasi, working range, dimensi, lifting
    capacity, equipment, halaman fitur.
  - Judul foto dikurasi di `tools/figures/overrides/brochure-zx200-5g-ks-en1.json` (per xref: judul Indonesia,
    kata kunci, `skip`). Contoh: "Interval perawatan: oli mesin 500 h, …, oli hidrolik 5.000 h" diambil dari
    label di brosur.
- Live: migration `manual_figures_photo` (file `20261117e_manual_figures_photo.sql`) sudah diterapkan.
  - Constraint `kind` + `'photo'`.
  - Penanda RPC baru: `#foto` (kind photo) dan `#operator` (kategori OPERATOR MANUAL).
- `figures.ts`:
  - Hint `photo` (foto/penampakan/tampak …) → foto +5, dan "foto unit ZX200-5G" tanpa nama komponen → foto brosur.
  - Hint `spec` → halaman spesifikasi brosur +8, jadi tidak kena penalti sheet.
  - Hint `upkeep` (oli/filter/grease/interval/…) → Operator's Manual +3, dan skema rangkaian −2.
  - Hint `operate` (tombol/menu/mode/towing…) → Operator's Manual +2.
  - "cara ganti filter …" dihitung perawatan berkala, bukan prosedur Workshop.
- Frontend: `KINDS` + `'photo'`. `types.ts`: `ManualFigureRef.kind` + `'photo'`.
- Migration `manual_figures_brochure_prio` (file `20261117f_manual_figures_brochure_prio.sql`) sudah diterapkan.
  Saat ada penanda apa pun, baris brosur ikut prio 0, supaya foto "interval perawatan" tidak terdesak ±150 baris
  perawatan Operator's Manual.
- Pertanyaan "letak/dimana …" tidak dihitung perawatan, jadi "dimana letak battery" tetap ke Component Layout.
- Total live: **1.918 gambar** (161 Circuit, 298 OP, 43 Parts Catalog, 226 Troubleshooting, 636 Workshop,
  495 Operator's Manual, 59 brosur).

## Update 17 Nov 2026 22:00: Parts Catalog utama ZX200-5G (PDCD-1-1)

- Formatnya beda dengan katalog inner: **gambar (raster 1-bit CCITT ±2100 px) di atas dan tabel di bawah dalam
  satu halaman**. Extractor: `extract_parts.py --layout combined`.
  - Crop berhenti di garis bingkai tabel, dan resolusi gambar asli dipertahankan (≤ 3200 px).
  - Tabel lanjutan tanpa gambar digabung ke gambar sebelumnya.
  - Sel yang menyatu dipisah: "YB60000068 PUMP-DEVICE" (PN + nama) dan "I YB60000069" (ICA + PN pengganti).
  - Keterangan "(t=1.0mm)" masuk ke nama part.
  - Kode S.C katalog utama (W/D/R) tidak ditampilkan karena artinya beda dengan katalog inner.
- Hasil: **179 gambar urai + 17 peta ilustrasi** (ILLUSTRATION CONTENTS, kind sheet), 24 MB, **992 PN unik**.
  Halaman index "GROUP NAME" dilewati.
- Ambiguitas PN dihitung per dokumen + grup. PN pump device YB60000068 → katalog utama (pemasangan, 059) + inner
  (isi pompa, 001) = dua grup, keduanya tampil.
- Total live: **2.114 gambar** (… + 196 Parts Catalog utama).

## Update 17 Nov 2026 22:45: Kapasitas & kecepatan

- Kapasitas (Free plan):
  - DB 184 MB dari 500 MB. Isinya `documents` 97 MB, `manual_figures` 36 MB (sebagian besar caption/fts di
    TOAST), `chat_sessions` 15 MB.
  - Storage 113 MB dari 1 GB (2.114 objek, semuanya gambar manual).
- RPC dipercepat (migration `manual_figures_rpc_speed` + `manual_figures_rpc_speed_plpgsql`, file
  `20261117g_manual_figures_rpc_speed.sql`).
  - Sebelumnya: 460–820 ms per panggilan, karena word_similarity/ts_rank dihitung untuk semua 2.114 baris dan
    fungsi SQL direncanakan dengan parameter generik.
  - Sekarang:
    - Kandidat dipilih lewat index dulu: fts → PN, lalu trigram hanya bila < p_limit.
    - Fungsi ditulis ulang ke plpgsql dengan `plan_cache_mode = force_custom_plan`.
    - `SET pg_trgm.word_similarity_threshold` ditolak untuk role migration, jadi memakai bawaan 0,6.
  - Hasil: **19–110 ms sebagai user login**. Hasil 28 pertanyaan uji identik sebelum dan sesudah (diff kosong).
- RLS initplan (migration `manual_figures_rls_initplan`, file `20261117h_…`): policy `manual_figures_read` dan
  `manual_figures_object_read` memakai `(select auth.email())`, jadi tidak dievaluasi per baris.
- Temuan advisor lain (bukan dari fitur ini, belum disentuh):
  - auth_rls_initplan di `documents`, `chat_sessions`, `bookmarks`, `message_feedback`, `live_sessions`,
    `usage_logs`.
  - `resolve_auth_email` bisa dipanggil anon.
  - Leaked password protection masih OFF.
  - Extension `vector`/`pg_trgm` ada di schema public.
  - Tabel di schema `backup` (±10 MB).

## Langkah berikutnya (urut)

1. **QA:** buka `review.html` dari `qa-gambar-zx200-5g-circuit.zip` dan cek judul, PN, dan keterbacaan. Gambar
   yang salah ditandai, lalu diperbaiki di extractor atau dinonaktifkan setelah upload.
2. **Cek keamanan Supabase:** pastikan Authentication → "Allow new users to sign up" dalam keadaan **OFF**.
   Batas baca gambar = `auth.email() is not null`, sama dengan `documents` (lihat temuan NV1 di
   `claude/security-audit-2026-09-23.md`).
3. ~~Upload~~ **selesai 17 Nov 10:10** (dari sesi Claude dengan secret key → **rotasi key itu** di Supabase → Settings → API Keys). Ekstraksi ulang/upload berikutnya dari laptop:
   ```powershell
   pip install pymupdf pillow
   python tools\figures\extract_circuit.py --pdf ZX200-5G_Circuit_Diagram.pdf --model ZX200-5G --doc-code TTDCD-EN-01 --out out\zx200-5g-circuit
   $env:SUPABASE_URL = "https://ipoxxshvtkragylisogv.supabase.co"
   $sec = Read-Host "service role key" -AsSecureString
   $env:SUPABASE_SERVICE_ROLE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
   python tools\figures\upload.py --out out\zx200-5g-circuit --dry-run
   python tools\figures\upload.py --out out\zx200-5g-circuit
   ```
   Service role key **hanya di laptop**, tidak boleh masuk Cloud Run atau commit. Folder `out/` sudah di-gitignore.
4. **Cek data masuk** (lewat MCP `execute_sql`, hanya-baca; per 17 Nov hasilnya 161/161 dan 161):
   ```sql
   select count(*), count(*) filter (where enabled) from public.manual_figures;          -- harap 161 / 161
   select count(*) from storage.objects where bucket_id = 'manual-figures';             -- harap 161
   ```
5. **Merge + deploy** branch (alur biasa: push → Pak Dwi pull & rebuild), lalu set env Cloud Run:
   `ENABLE_MANUAL_FIGURES=true`, `MANUAL_FIGURES_MODELS=ZX200-5G,ZX48U-5A`, `MANUAL_FIGURES_AUTO_ON_PN=false`.
   Saat update env, **jangan menimpa env lain**.
6. **Canary 7 hari:** pantau log `[figures]` dan `figs=` di `[ask]`, serta `usage_logs.tools_used` yang berisi
   `figures:*`. Feedback 👎 pada pesan bergambar menandakan gambar perlu dicek.

Rollback: `ENABLE_MANUAL_FIGURES=false`. Untuk satu gambar yang salah: `update public.manual_figures set
enabled = false where storage_path = '…'`. **Jangan di-DELETE**, karena riwayat chat menyimpan `id`/`storagePath`.

## Peta file

| File | Isi |
|---|---|
| `tools/figures/extract_circuit.py` | PDF → WebP lossless grayscale + `manifest.json` + `review.html`. Jenis gambar: `sheet`, `component` (anchor label `#PN` / simbol hidrolik), `connector` (sel connector chart), `tile` (harness A1) |
| `tools/figures/extract_manual.py` / `extract_parts.py` | Operational Principle (gambar + legenda callout) / Parts Catalog (gambar urai + tabel PN → `legend`, `part_numbers`) |
| `tools/figures/aliases.py` | alias komponen → kata kunci Indonesia/Inggris (deterministik, tanpa LLM) |
| `tools/figures/upload.py` | unggah aset + upsert baris (idempoten). Baris lama dari dokumen yang sama → `enabled=false` |
| `supabase/migrations/20261117_manual_figures.sql` | tabel, trigger fts/search_text, index, RLS, bucket privat + policy storage, RPC `match_manual_figures` (SECURITY INVOKER) |
| `supabase/tests/manual_figures.pglite.mjs` | uji migration offline di PGlite (22 cek) |
| `cloudrun/src/figures.ts` | `analyzeFigureIntent` di intent.ts (maksud teknisi), `selectFigures` (tujuan → sumber), `lookupFigures` (RPC + timeout), `figurePromptNote` |
| `cloudrun/src/orchestrator.ts` | lookup paralel dengan RAG, grace 250 ms sebelum prompt, catatan gambar ke LLM, `meta.figures` |
| `cloudrun/server.js` | flag env, `deps.figures` (mati untuk Live Voice/foto/model non-canary), SSE `ev:'figures'` sebelum `meta` |
| `cloudrun/src/types.ts` | `ManualFigureRef` + `Message.figures` (dipakai bersama oleh frontend) |
| `src/lib/figures.ts` | validasi ref, `supabase.storage.download` → Cache Storage (`dash5-figures-v1`, `dash5-pocket-figures`), bersihkan cache saat logout |
| `src/components/FigureStrip.tsx` | kartu thumbnail + `FigureLightbox` (pinch/double-tap/wheel zoom, sorotan `focus`, salin PN). **Tanpa createPortal**: lightbox dirender oleh induk |
| `src/hooks/useChat.ts`, `usePocket.ts`, `services/ai.ts`, `PocketModal.tsx`, `ChatWindow.tsx`, `AuthProvider.tsx` | integrasi pesan, bookmark offline, logout |
| `cloudrun/test/figures.test.cjs`, `figures-http.test.cjs` | 48 + 5 cek. Fixture: `cloudrun/test/fixtures/manual-figures-zx200.json` (manifest tanpa caption) |
| `docs/manual-figures.md` | runbook & aturan lengkap |

## Aturan pemilihan (ringkas)

- **Pemicu:** kata visual (`gambar/skema/diagram/wiring/pinout`), `letak/posisi`, kata `konektor`, atau susulan
  "ada gambarnya?" (istilah diambil dari pertanyaan user sebelumnya). PN tanpa kata visual hanya memicu kalau
  `AUTO_ON_PN=true`.
- **Diterima kalau:**
  - PN cocok di ≤ 2 gambar; **atau**
  - semua kata komponen ada di judul/keywords; **atau**
  - cosine ≥ 0,62 + ada kecocokan leksikal (embedding masih kosong di pilot).
- PN di > 2 gambar → tidak ditampilkan (`pn_ambiguous`), LLM diminta menanyakan nama komponen.
  Permintaan "exploded" tidak dijawab dengan gambar skematik.
- Maks. 2 gambar. Standard/Optional dari komponen yang sama dihitung satu. Sisanya masuk `more`.
- Catatan ke LLM: judul + halaman, larangan URL/markdown gambar, "skema ≠ letak fisik". Kalau user minta gambar
  tapi tidak ada → LLM bilang jujur. Kalau timeout/error → diam.

## Keputusan yang sudah diambil (jangan diulang tanpa alasan)

- **Tanpa index ANN** untuk embedding, sama dengan `documents` (HNSW di-rollback 10 Agustus 2026). Exact scan
  per model.
- **Gambar diambil langsung dari Storage** dengan sesi user (bukan proxy Cloud Run, bukan signed URL yang
  disimpan).
- **Tidak ada tombol simpan/share ke WhatsApp** (risiko gambar manual Hitachi keluar dari aplikasi).
- Sorotan komponen = overlay CSS dari `focus`; pixel gambar asli tidak diubah.
- Resolusi crop: target tinggi huruf 17 px (`TARGET_FONT_PX`), maks. 3200 px, WebP lossless. Zoom lightbox
  dibatasi ~1,5× resolusi asli.

## Gotcha

- `dash5_private.is_document_reader()` **belum ada** di DB (migration `20261009` masih draft manual). Setelah
  diterapkan, **jalankan ulang** `20261117_manual_figures.sql` supaya policy ikut memakai fungsi itu.
- Extension `vector`/`pg_trgm` ada di schema `public` (temuan lama dari advisor, bukan dari fitur ini).
- Bookmark remote (`bookmarks`) belum punya kolom `figures`. Gambar bookmark hanya disimpan lokal.
- Halaman connector chart memakai quad (`qu`), bukan `re`. Label tegak di dalam fuse box (GLOW PLUG RELAY, ECF,
  EC_MOTOR) adalah nama sirkuit fuse, jadi extractor hanya menerima label horizontal sebagai anchor blok.
- `figures-http.test.cjs` men-set `PORT=0` karena `server.js` listen sendiri (bentrok dengan `demo-http`).
- `usePocket.test.cjs` men-stub `../lib/figures`. Kalau `lib/figures` menambah ekspor yang dipakai hook, stub
  juga perlu diperbarui.

## Perintah uji

```bash
cd cloudrun && npm test                                   # SEMUA SUITE LOLOS (termasuk Gambar manual 114/114, SSE 5/5)
npm test && npx tsc --noEmit && npx eslint .              # frontend: 74 lolos
node supabase/tests/manual_figures.pglite.mjs out/circuit/manifest.json out/op/manifest.json out/pc/manifest.json out/ts/manifest.json out/wm/manifest.json out/om/manifest.json out/br/manifest.json out/pcm/manifest.json   # 36 cek   # butuh: npm i @electric-sql/pglite
```

## Ekspansi berikutnya (belum dikerjakan)

1. Circuit Diagram ZX48U-5A sudah tersedia. Model berikutnya mencakup ZX138MF-5G (TTDAGF0-EN-01) dan ZW140 (TT4FE-E-00). Extractor
   memakai heuristik ZX200-5G; cek `review.html` per model. Beberapa halaman ZW140 berupa scan tanpa text layer
   dan butuh anchor manual.
2. ~~Parts Catalog exploded view~~ selesai untuk ZX200-5G PDCD-E1-1 (43 gambar). Berikutnya: katalog outer/
   attachment dan model lain. Jalankan `extract_parts.py`, lalu QA `review.html`.
3. Isi `embedding` (gemini-embedding-001, `RETRIEVAL_DOCUMENT`, 3072) untuk tier cosine. Ikuti
   `ingest-playbook` (embed di dalam Postgres).

---

### Potongan untuk `CLAUDE.md` lokal (opsional)

```markdown
## Gambar manual (manual_figures)
- Baca docs/handoff-manual-figures.md dan docs/manual-figures.md sebelum mengubah figures.ts, FigureStrip.tsx, atau tools/figures.
- Jangan pernah membuat/mengubah gambar teknis dengan model generatif; jangan biarkan LLM menulis URL gambar.
- Lebih baik 0 gambar daripada gambar salah. Gambar salah → enabled=false, jangan DELETE.
- Migration 20261117_manual_figures sudah live; jalankan ulang setelah 20261009 diterapkan.
```
