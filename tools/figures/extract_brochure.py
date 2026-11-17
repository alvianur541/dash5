#!/usr/bin/env python3
"""Foto & halaman brosur produk Hitachi → gambar manual (kategori BROCHURE).

Brosur berbeda dari manual teknis: isinya foto unit asli (berwarna, resolusi tinggi) + teks fitur + tabel
spesifikasi, dan halamannya berupa spread dua halaman (1190 pt). Hasil:

  kind='photo'  satu per foto: dirender dari PDF pada resolusi asli fotonya (bukan hasil kompresi ulang
                thumbnail), WebP berwarna q90. Judul = label foto ("Large storage space") atau judul fitur
                terdekat ("Comfort-Designed Operator Seat") + judul halaman; caption = paragraf fiturnya,
                jadi AI bisa menjelaskan foto dengan kalimat brosur sendiri.
  kind='sheet'  satu per setengah spread (= satu halaman A4 brosur), untuk spesifikasi, working range,
                dimensi, lifting capacity, dan halaman fitur utuh dengan callout (mis. ZAXIS 210H).

  python3 -I extract_brochure.py --pdf ZX200-5G_Brochure_KS-EN1.pdf --model ZX200-5G \
      --doc-code KS-EN1 --doc-name "Brosur ZAXIS 200 ZX200-5G (KS-EN1)" --out out/zx200-5g-brochure --skip-pages 8,15
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import sys

import pymupdf
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from aliases import aliases_for  # noqa: E402
from extract_circuit import slug, write_review  # noqa: E402

KATEGORI = "BROCHURE"
PHOTO_KW = ["foto", "foto unit", "brosur", "brochure", "penampakan", "tampilan", "fitur", "photo"]
SHEET_KW = [
    (re.compile(r"WORKING RANGE", re.I), ["jangkauan kerja", "working range", "jangkauan gali", "kedalaman gali", "max digging depth", "tinggi buang"]),
    (re.compile(r"DIMENSION", re.I), ["dimensi", "dimensi unit", "ukuran unit", "panjang lebar tinggi", "dimension"]),
    (re.compile(r"LIFTING", re.I), ["kapasitas angkat", "lifting capacity", "beban angkat", "tabel angkat"]),
    (re.compile(r"EQUIPMENT", re.I), ["perlengkapan", "standar dan opsional", "equipment", "opsi", "fitur standar"]),
    (re.compile(r"WEIGHT|GROUND PRESSURE", re.I), ["berat operasi", "operating weight", "ground pressure", "tekanan tanah"]),
    (re.compile(r"SPECIFICATION", re.I), ["spesifikasi", "spec", "spek", "specification", "kapasitas tangki", "tenaga mesin"]),
    (re.compile(r"BACKHOE ATTACHMENT|BUCKET", re.I), ["bucket", "kapasitas bucket", "pilihan bucket"]),
    (re.compile(r"DIGGING FORCE", re.I), ["gaya gali", "digging force", "breakout force"]),
]


def lines_of(page: pymupdf.Page) -> list[dict]:
    out = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            sp = [s for s in ln["spans"] if s["text"].strip()]
            if not sp:
                continue
            t = re.sub(r"\s+", " ", "".join(s["text"] for s in sp)).strip()
            f = sp[0]["font"]
            out.append({"r": pymupdf.Rect(ln["bbox"]), "t": t, "size": max(s["size"] for s in sp),
                        "bold": "Bold" in f or "Black" in f or bool(sp[0]["flags"] & 16), "font": f})
    return out


def merge_lines(ls: list[dict], gap: float = 3.5) -> list[dict]:
    """Baris judul yang terlipat ("No Compromise on Operator" / "Comfort") → satu entri."""
    ls = sorted(ls, key=lambda x: (round(x["r"].x0 / 8), x["r"].y0))
    out: list[dict] = []
    for x in ls:
        if out and abs(out[-1]["r"].x0 - x["r"].x0) < 12 and 0 <= x["r"].y0 - out[-1]["r"].y1 < gap and abs(out[-1]["size"] - x["size"]) < 1:
            out[-1] = {**out[-1], "r": out[-1]["r"] | x["r"], "t": f"{out[-1]['t']} {x['t']}"}
        else:
            out.append(dict(x))
    return out


def half_of(r: pymupdf.Rect, W: float) -> int:
    return 0 if W < 700 or (r.x0 + r.x1) / 2 < W / 2 else 1


def photos_of(page: pymupdf.Page, seen: set[int]) -> list[tuple[pymupdf.Rect, int]]:
    """Foto asli yang tertanam (xref): (bbox yang terlihat di halaman, xref). Tiap xref sekali saja (foto sampul
    yang dipakai ulang tidak dobel); ikon & thumbnail daftar isi (< 420 px) dilewati."""
    out = []
    for info in page.get_image_info(xrefs=True):
        x = info["xref"]
        r = pymupdf.Rect(info["bbox"]) & page.rect
        if x <= 0 or x in seen or r.is_empty or r.width < 60 or r.height < 40 or max(info["width"], info["height"]) < 420:
            continue
        seen.add(x)
        out.append((r, x))
    return out


def raw_photo(doc: pymupdf.Document, xref: int) -> Image.Image | None:
    """Piksel asli foto (tanpa teks/grafis yang menimpanya di halaman); latar transparan → putih.
    None untuk foto latar dekoratif bernada sepia (montase "Various Versions")."""
    pix = pymupdf.Pixmap(doc, xref)
    smask = doc.extract_image(xref).get("smask") or 0
    if pix.alpha:
        pix = pymupdf.Pixmap(pix, 0)
    if pix.n not in (1, 3):
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    im = Image.frombytes("RGB" if pix.n == 3 else "L", (pix.width, pix.height), pix.samples).convert("RGB")
    if smask:
        m = pymupdf.Pixmap(doc, smask)
        mask = Image.frombytes("L", (m.width, m.height), m.samples).resize(im.size)
        bg = Image.new("RGB", im.size, "white")
        bg.paste(im, (0, 0), mask)
        im = bg
    hsv = im.resize((60, 40)).convert("HSV").tobytes()
    px = [(hsv[i], hsv[i + 1]) for i in range(0, len(hsv), 3)]
    gray = sum(1 for _, sat in px if sat < 25) / len(px)
    other_hue = sum(1 for h, sat in px if sat > 50 and not 6 <= h <= 39) / len(px)   # di luar jingga-kuning
    if gray < 0.1 and other_hue < 0.02:
        return None
    return im


def encode(im: Image.Image, cap: int, q: int) -> tuple[bytes, int, int]:
    if max(im.size) > cap:
        im = im.copy()
        im.thumbnail((cap, cap), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=q, method=6)
    return buf.getvalue(), im.width, im.height


def render(page: pymupdf.Page, clip: pymupdf.Rect, zoom: float, cap: int, q: int) -> tuple[bytes, int, int]:
    zoom = min(zoom, cap / max(clip.width, clip.height))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=q, method=6)
    return buf.getvalue(), im.width, im.height


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--doc-code", required=True)
    ap.add_argument("--doc-name", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--skip-pages", default="", help="mis. 8,15 (halaman non-produk)")
    ap.add_argument("--overrides", default="", help="JSON {xref: {title, desc, keywords, skip}} hasil kurasi foto")
    a = ap.parse_args()
    skip = {int(x) for x in a.skip_pages.split(",") if x.strip()}
    overrides = json.load(open(a.overrides, encoding="utf-8")) if a.overrides else {}
    doc = pymupdf.open(a.pdf)
    model_slug, doc_slug = slug(a.model), slug(f"brochure-{a.doc_code}")
    os.makedirs(os.path.join(a.out, "assets"), exist_ok=True)
    rows: list[dict] = []
    seen_xref: set[int] = set()

    def emit(pno: int, kind: str, title: str, clip: pymupdf.Rect, data: bytes, w: int, h: int, caption: str, kws: list[str], legend: str | None) -> None:
        sha = hashlib.sha256(data).hexdigest()
        name = f"p{pno:04d}_{slug(title)[:60]}_{sha[:8]}.webp"
        with open(os.path.join(a.out, "assets", name), "wb") as fh:
            fh.write(data)
        rows.append({
            "model": a.model, "kategori": KATEGORI, "doc_name": a.doc_name, "page_num": pno, "fig_code": None,
            "kind": kind, "title": title[:200], "caption": caption[:4000], "part_numbers": [],
            "keywords": list(dict.fromkeys(k for k in kws if k))[:60],
            "storage_path": f"{model_slug}/{doc_slug}/{name}", "width": w, "height": h, "bytes": len(data),
            "focus": [], "source_rect": [round(v, 1) for v in clip], "source_hash": sha, "_file": name,
            "legend": legend,
        })

    for pno in range(1, doc.page_count + 1):
        if pno in skip:
            continue
        page = doc[pno - 1]
        W = page.rect.width
        ls = lines_of(page)
        titles = merge_lines([x for x in ls if x["size"] >= 16], gap=4)
        heads = merge_lines([x for x in ls if x["bold"] and 10.5 <= x["size"] < 16])
        labels = merge_lines([x for x in ls if x["bold"] and 5.5 <= x["size"] < 10.5], gap=2)
        body = [x for x in ls if not x["bold"] and 8.5 <= x["size"] < 10.5]
        n_half = 1 if W < 700 else 2

        def half_title(h: int) -> str:
            ts = [t for t in titles if half_of(t["r"], W) == h] or titles
            ts = sorted(ts, key=lambda t: (-t["size"], t["r"].y0))
            return ts[0]["t"] if ts else ""

        def paragraph(hd: dict) -> str:
            nxt = min((x["r"].y0 for x in heads if x is not hd and abs(x["r"].x0 - hd["r"].x0) < 25 and x["r"].y0 > hd["r"].y1), default=1e9)
            ps = [x for x in body if abs(x["r"].x0 - hd["r"].x0) < 25 and hd["r"].y1 - 2 <= x["r"].y0 < nxt and x["r"].y0 - hd["r"].y1 < 400]
            return " ".join(x["t"] for x in sorted(ps, key=lambda x: x["r"].y0))

        # --- foto ---
        photos = photos_of(page, seen_xref)
        # label foto (teks bold kecil di dalam foto atau tepat di bawahnya) milik foto TERKECIL yang memuatnya,
        # bukan foto latar besar di belakang kolase
        owner: dict[int, int] = {}
        for li, x in enumerate(labels):
            if len(x["t"]) > 60 or re.fullmatch(r"[\d\s.,%:/-]+", x["t"]):
                continue
            hits = [(clip.get_area(), pi) for pi, (clip, _) in enumerate(photos)
                    if (x["r"] & (clip + (-4, -4, 4, 18))).get_area() > 0.6 * x["r"].get_area()]
            if hits:
                owner[li] = min(hits)[1]
        for pi, (clip, xref) in enumerate(photos):
            h = half_of(clip, W)
            labs = [x for li, x in enumerate(labels) if owner.get(li) == pi]
            # judul fitur: di atas foto & kolomnya bertumpuk; kalau tidak ada, judul fitur terdekat di setengah halaman yang sama
            above = [x for x in heads if x["r"].y1 <= clip.y0 + 12 and min(x["r"].x1, clip.x1) - max(x["r"].x0, clip.x0) > 10]
            same_half = [x for x in heads if half_of(x["r"], W) == h]
            hd = (max(above, key=lambda x: x["r"].y1) if above else
                  min(same_half, key=lambda x: abs(x["r"].y0 - clip.y1) + abs(x["r"].x0 - clip.x0)) if same_half else None)
            ttl = half_title(h)
            lab = ", ".join(dict.fromkeys(x["t"] for x in sorted(labs, key=lambda x: (x["r"].y0, x["r"].x0))))[:90]
            main = lab or (hd["t"] if hd else "") or ttl or "ZAXIS 200"
            title = main if not ttl or ttl.lower() in main.lower() else f"{main} — {ttl}"
            title = f"Foto: {title}"
            para = paragraph(hd) if hd else ""
            im = raw_photo(doc, xref)
            if im is None:
                continue
            data, w, hgt = encode(im, 2200, 90)
            caption = (f"Foto brosur {a.doc_code} hal. {pno}. "
                       + (f"Fitur: {hd['t']}. " if hd else "") + (f"Label: {lab}. " if lab else "")
                       + (f"Halaman: {ttl}. " if ttl else "") + (f"Teks brosur: {para}" if para else ""))
            kws = PHOTO_KW + aliases_for(main, hd["t"] if hd else "", ttl) + ([hd["t"]] if hd else []) + ([lab] if lab else [])
            ov = overrides.get(str(xref), {})
            if ov.get("skip"):
                continue
            if ov.get("title"):
                # judul kurasi (bahasa teknisi) + konteks brosur tetap di caption
                title = f"Foto: {ov['title']}"
                caption = f"{ov.get('desc', '')} {caption}".strip()
                kws = ov.get("keywords", []) + aliases_for(ov["title"]) + kws
            emit(pno, "photo", title, clip, data, w, hgt, caption, kws, None)
            rows[-1]["_xref"] = xref

        # --- setengah spread = satu halaman brosur ---
        for h in range(n_half):
            clip = pymupdf.Rect(0, 0, W, page.rect.height) if n_half == 1 else pymupdf.Rect(h * W / 2, 0, (h + 1) * W / 2, page.rect.height)
            txt = [x for x in ls if half_of(x["r"], W) == h]
            if len(txt) < 3 and not any(half_of(r, W) == h for r, _ in photos):
                continue
            ttl = half_title(h) if any(half_of(t["r"], W) == h for t in titles) else ""
            # sub-judul tabel spesifikasi: huruf kapital tebal kecil ("WORKING RANGES", "DIMENSIONS")
            subs = [x["t"].strip() for x in sorted(labels + heads, key=lambda x: (x["r"].y0, x["r"].x0))
                    if half_of(x["r"], W) == h and x["t"].isupper() and len(x["t"]) > 4 and not re.search(r"\d", x["t"])]
            subs = list(dict.fromkeys(subs))[:6]
            name = ttl or (subs[0].title() if subs else "") or half_title(h) or "ZAXIS 200"
            title = f"Halaman brosur: {name}" + (f" — {', '.join(s.title() for s in subs if s.lower() != name.lower())[:110]}" if subs else "")
            title = re.sub(r" — $", "", title)
            data, w, hgt = render(page, clip, 2.6, 2400, 88)
            text = " ".join(x["t"] for x in sorted(txt, key=lambda x: (x["r"].x0 // 150, x["r"].y0)))
            kws = ["brosur", "brochure", "halaman brosur"] + aliases_for(name, *subs)
            for rx, kw in SHEET_KW:
                if rx.search(f"{name} {' '.join(subs)}"):
                    kws += kw
            heads_h = [x["t"] for x in heads if half_of(x["r"], W) == h]
            legend = "; ".join(dict.fromkeys(heads_h))[:2000] or None
            emit(pno, "sheet", title, clip, data, w, hgt,
                 f"Halaman brosur {a.doc_code} hal. {pno}{'' if n_half == 1 else ' ' + 'kiri' if h == 0 else ' kanan'}. {text}", kws, legend)

    seen: dict[str, int] = {}
    for r in rows:
        seen[r["title"]] = seen.get(r["title"], 0) + 1
    count: dict[str, int] = {}
    for r in rows:
        if seen[r["title"]] > 1:
            count[r["title"]] = count.get(r["title"], 0) + 1
            r["title"] = f"{r['title']} [{count[r['title']]}/{seen[r['title']]}]"[:200]
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
    write_review(a.out, rows, a.doc_name)
    print(f"{sum(r['kind'] == 'photo' for r in rows)} foto + {sum(r['kind'] == 'sheet' for r in rows)} halaman, "
          f"{sum(r['bytes'] for r in rows) / 1048576:.1f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
