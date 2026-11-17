# Handoff: Gambar Manual (manual_figures) untuk Claude Code

> Ringkasan untuk sesi Claude Code berikutnya. Baca ini dulu, lalu `docs/manual-figures.md` untuk runbook lengkap.
> Status per **17 Nov 2026, 10:15 WIB**.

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
   `ENABLE_MANUAL_FIGURES=true`, `MANUAL_FIGURES_MODELS=ZX200-5G`, `MANUAL_FIGURES_AUTO_ON_PN=false`.
   Saat update env, **jangan menimpa env lain**.
6. **Canary 7 hari:** pantau log `[figures]` dan `figs=` di `[ask]`, serta `usage_logs.tools_used` yang berisi
   `figures:*`. Feedback 👎 pada pesan bergambar menandakan gambar perlu dicek.

Rollback: `ENABLE_MANUAL_FIGURES=false`. Untuk satu gambar yang salah: `update public.manual_figures set
enabled = false where storage_path = '…'`. **Jangan di-DELETE**, karena riwayat chat menyimpan `id`/`storagePath`.

## Peta file

| File | Isi |
|---|---|
| `tools/figures/extract_circuit.py` | PDF → WebP lossless grayscale + `manifest.json` + `review.html`. Jenis gambar: `sheet`, `component` (anchor label `#PN` / simbol hidrolik), `connector` (sel connector chart), `tile` (harness A1) |
| `tools/figures/aliases.py` | alias komponen → kata kunci Indonesia/Inggris (deterministik, tanpa LLM) |
| `tools/figures/upload.py` | unggah aset + upsert baris (idempoten). Baris lama dari dokumen yang sama → `enabled=false` |
| `supabase/migrations/20261117_manual_figures.sql` | tabel, trigger fts/search_text, index, RLS, bucket privat + policy storage, RPC `match_manual_figures` (SECURITY INVOKER) |
| `supabase/tests/manual_figures.pglite.mjs` | uji migration offline di PGlite (22 cek) |
| `cloudrun/src/figures.ts` | `planFigureQuery` (intent), `selectFigures` (aturan pilih), `lookupFigures` (RPC + timeout), `figurePromptNote` |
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
cd cloudrun && npm test                                   # SEMUA SUITE LOLOS (termasuk Gambar manual 48/48, SSE 5/5)
npm test && npx tsc --noEmit && npx eslint .              # frontend: 74 lolos
node supabase/tests/manual_figures.pglite.mjs out/zx200-5g-circuit/manifest.json   # butuh: npm i @electric-sql/pglite
```

## Ekspansi berikutnya (belum dikerjakan)

1. Circuit diagram model lain: ZX48U-5A (TAEA-EN-01), ZX138MF-5G (TTDAGF0-EN-01), ZW140 (TT4FE-E-00). Extractor
   memakai heuristik ZX200-5G; cek `review.html` per model. Beberapa halaman ZW140 berupa scan tanpa text layer
   dan butuh anchor manual.
2. Parts Catalog exploded view (`kind='exploded'`): extractor baru (gambar + tabel callout, tabel bisa di halaman
   sebelah). Data `part_no/item_no/source_page` lama sudah hilang dari metadata `documents`.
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
