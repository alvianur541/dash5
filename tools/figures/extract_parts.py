#!/usr/bin/env python3
"""Ekstraksi gambar urai (exploded view) Parts Catalog Hitachi + pemetaan part number per gambar.

Pola katalog: halaman gambar (raster ±300 dpi, nomor item di gambar) diikuti halaman tabel
(ITEM | PART NO. | PART NAME | CODE | Q'TY | S.C | SERIAL NO. | ICA | REPLACEABLE PART NO. | Q'TY).
Satu grup (judul sama, mis. REGULATOR;PUMP) bisa punya beberapa gambar (005A/005B) dan tabel lanjutan.

Setiap gambar mendapat:
  part_numbers = semua PN di tabel grupnya (termasuk PN pengganti) → "gambar part 4179155" langsung ketemu
  legend       = "04-02 SLEEVE (4179155); 04-03 SPOOL (4179156); …" → nomor di gambar bisa dibaca tanpa katalog

  python3 -I extract_parts.py --pdf ZX200-5G_Parts_Katalog_Inner.pdf --model ZX200-5G \
      --doc-code PDCD-E1-1 --doc-name "Parts Catalog Equipment Components ZX200-5G (PDCD-E1-1)" --out out/zx200-5g-pc
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from aliases import aliases_for  # noqa: E402
from extract_circuit import Figure, norm_pn, render, slug, write_review  # noqa: E402

KATEGORI = "PARTS CATALOG"
PAGE_CODE_RE = re.compile(r"^\d{3}[A-Z]?$")
PN_RE = re.compile(r"^(?:[0-9]{6,8}|[A-Z]{1,3}[0-9]{5,10}[A-Z]?|[A-Z][0-9]{6}[A-Z]?)$")
# batas kolom tabel (pt, halaman A4) dari header ITEM / PART NO. / PART NAME / CODE / Q'TY / S.C / SERIAL / ICA / REPL.
COLS = [("item", 0, 57), ("pn", 57, 128), ("name", 128, 240), ("code", 240, 335), ("qty", 335, 365),
        ("sc", 365, 395), ("serial", 395, 455), ("ica", 455, 472), ("repl", 472, 541), ("rqty", 541, 600)]
SC_LABEL = {"K": "kit", "S": "service", "D": "dealer", "P": "partial"}


def page_info(page: pymupdf.Page) -> dict:
    lines = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            t = "".join(s["text"] for s in ln["spans"]).strip()
            if t:
                lines.append((pymupdf.Rect(ln["bbox"]), t, max(s["size"] for s in ln["spans"])))
    title = next((t for r, t, sz in lines if sz >= 13 and r.y0 < 60), "")
    code = next((t for r, t, _ in lines if r.y0 > 780 and PAGE_CODE_RE.match(t)), "")
    serial = next((t.split(":", 1)[-1].strip() for r, t, _ in lines if t.startswith("Serial No.")), "")
    is_table = any(t == "ITEM" for _, t, _ in lines)
    imgs = [pymupdf.Rect(i["bbox"]) for i in page.get_image_info() if i["bbox"][3] > 130]
    return {"title": title, "code": code, "serial": serial, "table": is_table, "imgs": imgs, "lines": lines}


def parse_table(lines: list[tuple[pymupdf.Rect, str, float]]) -> list[dict]:
    head_y = max((r.y1 for r, t, _ in lines if t in ("符号", "部品番号", "数量")), default=200)
    rows: dict[int, dict] = {}
    for r, t, _ in lines:
        if r.y0 <= head_y or r.y0 > 770:
            continue
        col = next((c for c, lo, hi in COLS if lo <= r.x0 < hi), None)
        if col is None:
            continue
        key = round(r.y0 / 3)
        row = rows.setdefault(key, {"y": r.y0})
        row[col] = (row.get(col, "") + " " + t).strip()
    out: list[dict] = []
    for row in sorted(rows.values(), key=lambda x: x["y"]):
        if set(row) <= {"y", "name"} and out:
            out[-1]["note"] = (out[-1].get("note", "") + " " + row["name"]).strip()   # "<for transportation>"
            continue
        if not (row.get("pn") or row.get("name")):
            continue
        out.append(row)
    return out


def clean_name(n: str) -> str:
    n = re.sub(r"\bDCE\w+", "", n or "")            # kolom CODE yang terbaca masuk ke nama
    n = re.sub(r"\s+[0-9]{6,}[A-Z]?(?:_\d)?\s*$", "", n)
    return re.sub(r"^\*+\s*", "", n).strip()


def group_keywords(title: str, rows: list[dict]) -> list[str]:
    base = re.sub(r"[;.,()]", " ", title)
    kw = aliases_for(base, f"PC {base}")
    names = {clean_name(r.get("name", "")).upper() for r in rows}
    extra = ["gambar urai", "exploded view", "parts catalog", "katalog part", "sparepart"]
    if any("KIT;SEAL" in n or "KIT SEAL" in n for n in names):
        extra += ["seal kit", "kit seal", "seal kit " + aliases_for(base)[0] if aliases_for(base) else "seal kit"]
    return list(dict.fromkeys(kw + extra))[:60]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--doc-code", required=True)
    ap.add_argument("--doc-name", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    doc = pymupdf.open(a.pdf)
    model_slug, doc_slug = slug(a.model), slug(f"parts-catalog-{a.doc_code}")
    os.makedirs(os.path.join(a.out, "assets"), exist_ok=True)

    infos = [page_info(p) for p in doc]
    # kelompokkan halaman berurutan dengan judul sama: [gambar, tabel, gambar, tabel, …]
    groups: list[dict] = []
    for i, inf in enumerate(infos):
        if not inf["title"] or inf["title"] in ("COVER",) or not (inf["table"] or inf["imgs"]):
            continue
        if inf["table"] and any(t in ("PARTS INDEX", "GROUP NAME") for _, t, _ in inf["lines"]):
            continue
        num = re.sub(r"[A-Z]$", "", inf["code"]) if (inf["imgs"] and not inf["table"] and inf["code"]) else None
        same = groups and groups[-1]["title"] == inf["title"] and groups[-1]["last"] == i - 1
        # judul sama tapi nomor halaman gambar lain (007 vs 009 = dua regulator berbeda) → grup baru;
        # 005A/005B = satu grup dengan tabel lanjutan
        if same and num is not None and groups[-1]["num"] is not None and num != groups[-1]["num"]:
            same = False
        if same:
            g = groups[-1]
        else:
            g = {"title": inf["title"], "drawings": [], "rows": [], "serial": inf["serial"], "num": None}
            groups.append(g)
        g["last"] = i
        if inf["table"]:
            g["rows"] += parse_table(inf["lines"])
        elif inf["imgs"] and inf["code"]:
            g["drawings"].append((i, inf))
            g["num"] = num

    out_rows = []
    for g in groups:
        rows = g["rows"]
        pns: list[str] = []
        for r in rows:
            for c in ("pn", "repl"):
                v = re.sub(r"^DCE", "", (r.get(c) or "").strip())
                if PN_RE.match(v):
                    p = norm_pn(v)
                    if p not in pns:
                        pns.append(p)
        legend = "; ".join(
            f"{r.get('item', '').replace('･', '-').strip() or '-'} {clean_name(r.get('name', ''))}"
            + (f" ({r['pn']})" if PN_RE.match((r.get('pn') or '').strip()) else "")
            + (f" ×{r['qty']}" if r.get("qty") and r["qty"] != "1" else "")
            + (f" [{SC_LABEL.get(r['sc'], r['sc'])}]" if r.get("sc") in SC_LABEL else "")
            + (f" → ganti {re.sub(r'^DCE', '', r['repl'])}" if r.get("repl") else "")
            for r in rows if clean_name(r.get("name", "")))
        assy = next((r for r in rows if r.get("pn") and not r.get("item")), None)
        kws = group_keywords(g["title"], rows)
        multi = len(g["drawings"]) > 1
        for k, (pi, inf) in enumerate(g["drawings"], 1):
            page = doc[pi]
            clip = inf["imgs"][0]
            for r in inf["imgs"][1:]:
                clip |= r
            clip = (clip + (-4, -4, 4, 4)) & page.rect
            part = f" {k}/{len(g['drawings'])}" if multi else ""
            title = f"{g['title']} — gambar urai{part} (hal. {inf['code']})"
            fobj = Figure(pi + 1, "exploded", title, clip, 3.6)
            data, w, h = render(page, fobj)
            sha = hashlib.sha256(data).hexdigest()
            name = f"p{pi + 1:04d}_{slug(g['title'] + '-' + inf['code'])}_{sha[:8]}.webp"
            with open(os.path.join(a.out, "assets", name), "wb") as fh:
                fh.write(data)
            caption = (f"Gambar urai Parts Catalog {a.doc_code} hal. {inf['code']}, grup {g['title']}"
                       + (f" (assy {assy['pn']})" if assy else "")
                       + f", serial {g['serial'] or '-'}. Daftar part: {legend}")
            out_rows.append({
                "model": a.model, "kategori": KATEGORI, "doc_name": a.doc_name, "page_num": pi + 1,
                "fig_code": inf["code"], "kind": "exploded", "title": title[:200], "caption": caption[:4000],
                "part_numbers": pns[:200], "keywords": kws,
                "storage_path": f"{model_slug}/{doc_slug}/{name}", "width": w, "height": h, "bytes": len(data),
                "focus": [], "source_rect": [round(v, 1) for v in clip], "source_hash": sha, "_file": name,
                "legend": legend[:2000] or None, "_rows": len(rows),
            })
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(out_rows, fh, ensure_ascii=False, indent=1)
    write_review(a.out, out_rows, a.doc_name)
    print(f"{len(out_rows)} gambar urai dari {len(groups)} grup, {sum(r['bytes'] for r in out_rows)/1048576:.1f} MB, "
          f"PN unik {len({p for r in out_rows for p in r['part_numbers']})}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
