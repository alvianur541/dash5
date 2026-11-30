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


# katalog utama (PDCD-1-1): gambar di atas, tabel di bawah dalam SATU halaman; kolom nama Jepang menggantikan CODE
COLS_MAIN = [("item", 0, 60), ("pn", 60, 120), ("name", 120, 240), ("jname", 240, 350), ("qty", 350, 375),
             ("sc", 375, 405), ("serial", 405, 466), ("ica", 466, 490), ("repl", 490, 545), ("rqty", 545, 600)]


def parse_table(lines: list[tuple[pymupdf.Rect, str, float]], cols: list | None = None) -> list[dict]:
    cols = cols or COLS
    head_y = max((r.y1 for r, t, _ in lines if t in ("符号", "部品番号", "数量")), default=200)
    rows: dict[int, dict] = {}
    for r, t, _ in lines:
        if r.y0 <= head_y or r.y0 > 770:
            continue
        col = next((c for c, lo, hi in cols if lo <= r.x0 < hi), None)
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


def pns_and_legend(rows: list[dict]) -> tuple[list[str], str]:
    pns: list[str] = []
    for r in rows:
        for c in ("pn", "repl"):
            v = re.sub(r"^DCE", "", re.sub(r"\s+", "", (r.get(c) or "")))
            if PN_RE.match(v):
                p = norm_pn(v)
                if p not in pns:
                    pns.append(p)
    def pn_of(r: dict, c: str) -> str:
        return re.sub(r"^DCE", "", re.sub(r"\s+", "", r.get(c) or ""))
    legend = "; ".join(
        f"{r.get('item', '').replace('･', '-').strip() or '-'} {clean_name(r.get('name', ''))}"
        + (f" ({pn_of(r, 'pn')})" if PN_RE.match(pn_of(r, 'pn')) else "")
        + (f" ×{r['qty']}" if r.get("qty") and r["qty"] != "1" else "")
        + (f" [{SC_LABEL.get(r['sc'], r['sc'])}]" if r.get("sc") in SC_LABEL else "")
        + (f" → ganti {pn_of(r, 'repl')}" if PN_RE.match(pn_of(r, 'repl')) else "")
        for r in rows if clean_name(r.get("name", "")))
    return pns, legend


def main_combined(a: argparse.Namespace) -> int:
    """Katalog utama: tiap halaman = gambar urai (vektor, atas) + tabel (bawah). Halaman tabel lanjutan tanpa gambar
    digabung ke gambar sebelumnya. Halaman ILLUSTRATION CONTENTS = peta grup (kind sheet)."""
    doc = pymupdf.open(a.pdf)
    model_slug, doc_slug = slug(a.model), slug(f"parts-catalog-{a.doc_code}")
    os.makedirs(os.path.join(a.out, "assets"), exist_ok=True)
    figs: list[dict] = []
    toc = doc.get_toc()
    illus = next(((p0, next((t[2] for t in toc if t[2] > p0 and t[0] == 1), p0 + 1)) for lvl, ttl, p0 in toc if lvl == 1 and "ILLUSTRATION" in ttl.upper()), None)
    for pi in range(doc.page_count):
        page = doc[pi]
        inf = page_info(page)
        if illus and illus[0] <= pi + 1 < illus[1]:
            # peta ilustrasi: judul grup (huruf besar) + rentang halaman ("P.070-P.076")
            big = [t for r, t, sz in inf["lines"] if 60 < r.y0 < 110 and re.search(r"[A-Z]{3}", t) and not re.match(r"^P\.\d", t)]
            rng = next((t for r, t, sz in inf["lines"] if re.match(r"^P\.\d{3}", t)), "")
            if not big or big[0].upper().startswith("GROUP NAME"):
                continue
            figs.append({"pi": pi, "kind": "sheet", "title": f"Peta ilustrasi parts catalog: {big[0]}" + (f" ({rng})" if rng else ""),
                         "clip": pymupdf.Rect(page.rect.x0 + 10, 60, page.rect.x1 - 10, 780), "rows": [], "group": big[0], "code": rng})
            continue
        if not inf["title"] or not inf["table"] or any(t in ("PARTS INDEX",) for _, t, _ in inf["lines"]):
            continue
        # batas atas tabel = baris header tertinggi (ICA / REPLACEABLE PART) dikurangi garis bingkai tabel
        table_top = min((r.y0 for r, t, _ in inf["lines"] if t in ("ITEM", "ICA", "REPLACEABLE PART", "S.C")), default=470)
        frame = [pymupdf.Rect(d["rect"]).y0 for d in page.get_drawings()
                 if pymupdf.Rect(d["rect"]).width > 300 and table_top - 25 < pymupdf.Rect(d["rect"]).y0 < table_top]
        table_top = min([table_top] + frame) - 2
        lines = [(r, t, sz) for r, t, sz in inf["lines"]]
        rows = parse_table(lines, COLS_MAIN)
        for r in rows:
            r.pop("sc", None)       # arti kode S.C (W/D/R) di katalog utama berbeda dari katalog inner → tidak ditampilkan
        for r in rows:
            # sel yang menyatu: "YB60000068 PUMP-DEVICE" (PN+nama), "I YB60000069" (ICA+PN pengganti)
            tok = (r.get("pn") or "").split()
            if len(tok) >= 2 and PN_RE.match(tok[0]) and not tok[1].isdigit():
                r["pn"], r["name"] = tok[0], f"{' '.join(tok[1:])} {r.get('name', '')}".strip()
            tok = (r.get("ica") or "").split()
            if len(tok) == 2 and len(tok[0]) == 1 and PN_RE.match(tok[1]) and not r.get("repl"):
                r["ica"], r["repl"] = tok[0], tok[1]
        merged: list[dict] = []
        for r in rows:
            # baris keterangan ("(t=1.0mm)") tanpa item/PN/qty → bagian dari nama baris di atasnya
            if merged and not r.get("item") and not r.get("pn") and not r.get("qty") and r.get("name"):
                merged[-1]["name"] = f"{merged[-1].get('name', '')} {r['name']}".strip()
                continue
            merged.append(r)
        rows = merged
        region = pymupdf.Rect(15, 103, page.rect.x1 - 15, table_top - 3)
        # gambar = raster 1-bit (CCITT, ±2100 px) di atas tabel; kadang vektor
        imgs = [(pymupdf.Rect(i["bbox"]) & region, i["width"] / max(1.0, i["bbox"][2] - i["bbox"][0]))
                for i in page.get_image_info() if i["width"] > 300 and pymupdf.Rect(i["bbox"]).intersects(region)]
        vec = [r for r, _ in imgs] + [pymupdf.Rect(d["rect"]) for d in page.get_drawings()
                                      if pymupdf.Rect(d["rect"]) in region and pymupdf.Rect(d["rect"]).get_area() > 4]
        has_drawing = bool(imgs) or len(vec) > 15
        if not has_drawing:
            if figs and figs[-1]["kind"] == "exploded" and figs[-1]["group"] == inf["title"]:
                figs[-1]["rows"] += rows            # tabel lanjutan
            continue
        clip = vec[0]
        for r in vec[1:]:
            clip |= r
        for r, t, _ in lines:
            if r.intersects(region) and r.y0 > 103:
                clip |= r
        clip = (clip + (-8, -8, 8, 8)) & region
        figs.append({"pi": pi, "kind": "exploded", "title": f"{inf['title']} — gambar urai (hal. {inf['code']})",
                     "clip": clip, "rows": rows, "group": inf["title"], "code": inf["code"], "serial": inf["serial"],
                     "zoom": max([3.0] + [z for _, z in imgs])})
    out_rows = []
    for f in figs:
        page = doc[f["pi"]]
        # resolusi asli gambar raster (±4,5 px/pt), dibatasi 3200 px sisi terpanjang
        z = f.get("zoom", 2.4)
        z = min(z, 3200 / max(f["clip"].width, f["clip"].height))
        fobj = Figure(f["pi"] + 1, f["kind"], f["title"], f["clip"], z)
        data, w, h = render(page, fobj)
        sha = hashlib.sha256(data).hexdigest()
        name = f"p{f['pi'] + 1:04d}_{slug(f['group'] + '-' + (f['code'] or ''))[:60]}_{sha[:8]}.webp"
        with open(os.path.join(a.out, "assets", name), "wb") as fh:
            fh.write(data)
        pns, legend = pns_and_legend(f["rows"])
        base = re.sub(r"[;.,()]", " ", f["group"])
        if f["kind"] == "sheet":
            kws = aliases_for(base) + ["peta parts catalog", "ilustrasi katalog", "parts catalog", "katalog part", "letak grup part"]
            caption = f"Peta ilustrasi Parts Catalog {a.doc_code}: grup {f['group']} {f['code']}. Halaman PDF {f['pi'] + 1}."
        else:
            kws = group_keywords(f["group"], f["rows"])
            assy = next((r for r in f["rows"] if r.get("pn") and not r.get("item")), None)
            caption = (f"Gambar urai Parts Catalog {a.doc_code} hal. {f['code']}, grup {f['group']}"
                       + f", serial {f.get('serial') or '-'}. Daftar part: {legend}")
        out_rows.append({
            "model": a.model, "kategori": KATEGORI, "doc_name": a.doc_name, "page_num": f["pi"] + 1,
            "fig_code": f["code"] or None, "kind": f["kind"], "title": f["title"][:200], "caption": caption[:4000],
            "part_numbers": pns[:200], "keywords": kws[:60],
            "storage_path": f"{model_slug}/{doc_slug}/{name}", "width": w, "height": h, "bytes": len(data),
            "focus": [], "source_rect": [round(v, 1) for v in f["clip"]], "source_hash": sha, "_file": name,
            "legend": legend[:2000] or None, "_rows": len(f["rows"]),
        })
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(out_rows, fh, ensure_ascii=False, indent=1)
    write_review(a.out, out_rows, a.doc_name)
    print(f"{sum(r['kind'] == 'exploded' for r in out_rows)} gambar urai + {sum(r['kind'] == 'sheet' for r in out_rows)} peta ilustrasi, "
          f"{sum(r['bytes'] for r in out_rows)/1048576:.1f} MB, PN unik {len({p for r in out_rows for p in r['part_numbers']})}")
    return 0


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
    ap.add_argument("--layout", choices=["split", "combined"], default="split",
                    help="split: halaman gambar & tabel terpisah (katalog inner); combined: gambar+tabel satu halaman (katalog utama)")
    a = ap.parse_args()
    if a.layout == "combined":
        return main_combined(a)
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
