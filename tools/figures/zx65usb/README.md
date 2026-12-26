# Gambar & teks manual ZX65USB-5A (18 Des 2026)

Sumber: OneDrive `Manual Files/ZX-5G (and -3)`. Model + prefix storage `zx65usb-5a/` sudah tertanam di script.

| Script | Dokumen | Hasil |
|---|---|---|
| `extract_parts_old.py <pdf> <doc_code> <doc_name> <slug> <kategori> <sistem> <out>` | PAFA-E1-1, PAFA-EG1-1 (katalog format lama) | `figs.json` + `text.json` |
| `extract_circuit65.py` | TAFA-EN-01_Circuit (12 lembar, teks outline → OCR tesseract) | lembar penuh + potongan |
| `extract_om_text.py <pdf> <out.json>` / `extract_om_figs.py` | Operator's Manual ENMADC-EN1-4 | teks per judul/item perawatan, gambar |
| `extract_manual.py` | Technical Manual TAFA-EN-01 | Section 1–3 → OPERATIONAL PRINCIPLE, 4–5 → TROUBLESHOOTING (diubah setelah ekstraksi) |
| `extract_wm.py` | Workshop Manual WAFA-EN-00 | gambar + langkah prosedur |

Unggah: `upload_figs.py` (gambar + embedding) dan `ingest_text.py` (teks `documents`) lewat edge function sementara
`tmp-fig-upload` (token + kedaluwarsa). Butuh `GEMINI_API_KEY` di environment; tidak ada key di file.
Saring dulu chunk/gambar yang hanya berlaku model lain (ZX33U/38U/48U/55U) sebelum unggah.
