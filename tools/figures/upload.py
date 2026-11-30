#!/usr/bin/env python3
"""Unggah hasil extract_circuit.py ke Supabase: WebP → bucket `manual-figures`, baris → public.manual_figures.

Jalankan dari laptop (bukan Cloud Run). Butuh service_role key — JANGAN commit, JANGAN taruh di Cloud Run.
  PowerShell 5.1:
    $env:SUPABASE_URL = "https://ipoxxshvtkragylisogv.supabase.co"
    $sec = Read-Host "service role key" -AsSecureString
    $env:SUPABASE_SERVICE_ROLE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
    python upload.py --out out\\zx200-5g-circuit --dry-run
    python upload.py --out out\\zx200-5g-circuit

Idempoten: aset dengan path sama dilewati (nama file memuat hash isi), baris di-upsert berdasarkan storage_path.
Baris lama dari dokumen yang sama yang tidak ada lagi di manifest TIDAK dihapus — dinonaktifkan (enabled=false)
supaya riwayat chat yang merujuknya tetap aman. Hanya pustaka standar Python.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BUCKET = "manual-figures"
COLS = ["model", "kategori", "doc_name", "page_num", "fig_code", "kind", "title", "caption", "part_numbers",
        "keywords", "storage_path", "width", "height", "bytes", "focus", "source_rect", "source_hash"]


def req(method: str, url: str, key: str, body: bytes | None = None, headers: dict | None = None) -> tuple[int, bytes]:
    h = {"apikey": key, "Authorization": f"Bearer {key}"}
    h.update(headers or {})
    r = urllib.request.Request(url, data=body, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="folder hasil extract_circuit.py (berisi manifest.json & assets/)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    base = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not base or not key:
        print("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi", file=sys.stderr)
        return 2
    rows = json.load(open(os.path.join(a.out, "manifest.json"), encoding="utf-8"))
    print(f"{len(rows)} figure di manifest, total {sum(r['bytes'] for r in rows) / 1048576:.1f} MB")

    up = skip = 0
    for r in rows:
        path = r["storage_path"]
        data = open(os.path.join(a.out, "assets", r["_file"]), "rb").read()
        if len(data) != r["bytes"]:
            print(f"ukuran berubah sejak ekstraksi: {path}", file=sys.stderr)
            return 1
        if a.dry_run:
            continue
        st, body = req("POST", f"{base}/storage/v1/object/{BUCKET}/{urllib.parse.quote(path)}", key, data,
                       {"Content-Type": "image/webp", "x-upsert": "false", "Cache-Control": "max-age=31536000, immutable"})
        if st in (200, 201):
            up += 1
        elif st in (400, 409) and b"exists" in body.lower():
            skip += 1
        else:
            print(f"gagal unggah {path}: HTTP {st} {body[:200]!r}", file=sys.stderr)
            return 1
    print(f"aset: {up} diunggah, {skip} sudah ada")

    payload = [{c: r.get(c) for c in COLS} | {"enabled": True} for r in rows]
    if a.dry_run:
        print("dry-run: tidak ada yang ditulis")
        return 0
    for i in range(0, len(payload), 100):
        st, body = req("POST", f"{base}/rest/v1/manual_figures?on_conflict=storage_path", key,
                       json.dumps(payload[i:i + 100]).encode(),
                       {"Content-Type": "application/json", "Prefer": "resolution=merge-duplicates,return=minimal"})
        if st not in (200, 201, 204):
            print(f"gagal upsert baris {i}: HTTP {st} {body[:300]!r}", file=sys.stderr)
            return 1
    print(f"baris: {len(payload)} di-upsert")

    # nonaktifkan baris lama dokumen yang sama yang tidak ada di manifest ini (mis. crop diganti)
    model, doc = rows[0]["model"], rows[0]["doc_name"]
    keep = ",".join(f'"{r["storage_path"]}"' for r in rows)
    q = (f"model=eq.{urllib.parse.quote(model)}&doc_name=eq.{urllib.parse.quote(doc)}"
         f"&storage_path=not.in.({urllib.parse.quote(keep)})&enabled=is.true")
    st, body = req("PATCH", f"{base}/rest/v1/manual_figures?{q}", key, json.dumps({"enabled": False}).encode(),
                   {"Content-Type": "application/json", "Prefer": "return=representation"})
    if st in (200, 204):
        n = len(json.loads(body or b"[]"))
        print(f"baris lama dinonaktifkan: {n}")
    else:
        print(f"peringatan: gagal menonaktifkan baris lama: HTTP {st} {body[:200]!r}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
