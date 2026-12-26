# ZX138MF-5G — extractor gambar manual (15 Des 2026)

Dipakai untuk mengisi `public.manual_figures` model `ZX138MF-5G` (596 gambar, prefix storage `zx138mf-5g/`).
Ditulis ulang di sesi Claude karena extractor utama (`tools/figures/*.py`) belum ada di laptop saat itu; format output
sama dengan baris ZX200-5G/ZX48U-5A (kategori, kind, title, caption, legend, keywords, source_rect, source_hash).

| Script | Sumber | Hasil |
|---|---|---|
| `extract_manual.py <pdf> <KATEGORI> <doc_name> <slug> <out>` | TODAGF0-EN-01 (Operational Principle), TTDAGF0-EN-01 rev 20260803 (Troubleshooting) | crop grafik di atas kode gambar `XXXX-00-00-000`, legenda di bawahnya, judul = heading halaman (baris heading yang terbungkus digabung) + grup |
| `extract_brochure.py` | KS-EN395HMAP-ID (brosur Indonesia, teks berupa outline) | 17 foto kurasi + 8 halaman; angka spesifikasi dicek dari render resolusi tinggi |
| `extract_circuit.py` | TTDAGF0-EN-01 Circuit (13 lembar A1) | lembar penuh + potongan grid; label NFKC, P/N `#xxxxxxx` ke `part_numbers`, typo PIROT/IMFORMATION dinormalkan di judul |
| `upload.py` | folder hasil di atas | upload webp + upsert baris + embedding (RETRIEVAL_DOCUMENT, 3072; embedding_768 dari trigger) |

Catatan: `upload.py` dulu memakai edge function sementara `tmp-fig-upload` (sekarang dimatikan). Untuk ingest berikutnya
pakai `tools/figures/upload.py` + `embed_figures_key.py` dengan secret key dari env. Jangan menyebut unit lain di judul
(mis. "ZX110MF-5G/130-5G/138MF-5G") — `unitLain()` di `cloudrun/src/figures.ts` membuang gambar yang judulnya hanya
menyebut keluarga ZX110/ZX130.
