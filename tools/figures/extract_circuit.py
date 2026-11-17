#!/usr/bin/env python3
"""Ekstraksi gambar manual (Circuit Diagram) → aset WebP + manifest untuk public.manual_figures.

Deterministik, tanpa model generatif. Gambar adalah render vektor halaman PDF asli
(tanpa diubah); sorotan komponen disimpan sebagai metadata `focus` (kotak relatif),
bukan digambar ke pixel.

Pemakaian:
  python3 -I extract_circuit.py --pdf ZX200-5G_Circuit.pdf --model ZX200-5G \
      --doc-code TTDCD-EN-01 --out out/zx200-5g-circuit

Hasil:
  out/assets/<storage_path>   (WebP, lossless untuk line-art)
  out/manifest.json           (satu objek per figure, kolom = tabel manual_figures)
  out/review.html             (contact sheet untuk QA manusia)
"""
from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import os
import re
import statistics
import sys
from dataclasses import dataclass, field

import pymupdf
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from aliases import aliases_for, norm  # noqa: E402

KATEGORI = "Circuit Diagram"
CAUTION = ("Part number di gambar ini hanya referensi (catatan pabrik pada lembar diagram). "
           "Untuk order part, cek Parts Catalog.")
TARGET_FONT_PX = 17.0          # tinggi huruf di resolusi asli: terbaca di HP + ruang zoom ~1,5× tanpa pecah
MAX_LONG_EDGE = 3200           # batas sisi panjang aset
MAX_BYTES = 900 * 1024         # batas ukuran file (line-art lossless biasanya 40–300 KB)
PN_RE = re.compile(r"^#\s?(\d{7})$")
HOUSING_PN_RE = re.compile(r"^(?:\d{4}-\d{4}(?:-\d{2})?|\d{6}-\d|\d{4}-\d{4}|[A-Z]{2}\d{5}[A-Z0-9]{1,4}|\d{6}-\d{4}(?:_\w+)?|[0-9A-Z]{4,6}-\d{4,5}[A-Z]?)$")
LABEL_RE = re.compile(r"[A-Z][A-Z0-9_./ ()-]{2,}")


@dataclass
class Span:
    text: str
    rect: pymupdf.Rect
    size: float
    horizontal: bool = True


@dataclass
class Figure:
    page: int
    kind: str                     # sheet | component | connector | tile
    title: str
    clip: pymupdf.Rect
    zoom: float
    anchors: list[pymupdf.Rect] = field(default_factory=list)
    labels: list[str] = field(default_factory=list)       # label komponen utama (judul)
    part_numbers: list[str] = field(default_factory=list)
    fig_code: str | None = None
    extra_caption: str = ""


def slug(s: str, n: int = 48) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s[:n].strip("-") or "fig"


def norm_pn(s: str) -> str:
    return re.sub(r"[^0-9A-Z]", "", s.upper())


def page_spans(page: pymupdf.Page) -> list[Span]:
    out = []
    for b in page.get_text("dict")["blocks"]:
        for line in b.get("lines", []):
            for s in line["spans"]:
                t = s["text"].strip()
                if t:
                    out.append(Span(t, pymupdf.Rect(s["bbox"]), s["size"], abs(line["dir"][0]) > 0.9))
    return out


def page_zoom(spans: list[Span]) -> float:
    sizes = [s.size for s in spans if 2 < s.size < 12]
    med = statistics.median(sizes) if sizes else 8
    return max(1.5, min(4.0, TARGET_FONT_PX / med))


def sheet_title(spans: list[Span]) -> str:
    big = max(spans, key=lambda s: s.size)
    t = big.text
    t = re.sub(r"^ZX[\d/A-Z-]+\s+", "", t).strip()
    return t.title().replace("Gsm", "GSM").replace("(Mobile", "(Mobile")


def fit_clip(center: pymupdf.Point, w: float, h: float, page_rect: pymupdf.Rect) -> pymupdf.Rect:
    w, h = min(w, page_rect.width), min(h, page_rect.height)
    x0 = min(max(center.x - w / 2, page_rect.x0), page_rect.x1 - w)
    y0 = min(max(center.y - h / 2, page_rect.y0), page_rect.y1 - h)
    return pymupdf.Rect(x0, y0, x0 + w, y0 + h)


def labels_in(spans: list[Span], clip: pymupdf.Rect, limit: int = 80) -> list[str]:
    seen, out = set(), []
    for s in spans:
        if s.rect.intersects(clip) and clip.contains(s.rect.tl) and LABEL_RE.fullmatch(s.text) and re.search(r"[A-Z]{2}", s.text):
            if s.text not in seen:
                seen.add(s.text)
                out.append(s.text)
        if len(out) >= limit:
            break
    return out


def pretty(label: str) -> str:
    return re.sub(r"\s+", " ", label.replace("_", " ")).strip()


# ---------- penemu figure per jenis halaman ----------

WEAK_NAMES = {"STOP", "CUT", "SEC", "LINK", "NORMAL", "ON", "OFF", "ALARM", "SIGNAL", "LAMP"}


def components_electrical(pno: int, spans: list[Span], prect: pymupdf.Rect, zoom: float) -> list[Figure]:
    """Anchor = label komponen di atas '#PN' + blok besar tanpa PN (controller, fuse box)."""
    anchors: list[tuple[str, str | None, pymupdf.Rect]] = []
    for s in spans:
        m = PN_RE.match(s.text)
        if not m:
            continue
        cands = [o for o in spans
                 if o is not s and LABEL_RE.fullmatch(o.text) and re.search(r"[A-Z]{3}", o.text)
                 and -14 < (o.rect.y1 - s.rect.y0) < 2 and abs(o.rect.x0 - s.rect.x0) < 35
                 and not PN_RE.match(o.text)]
        cands.sort(key=lambda o: (abs(o.rect.y1 - s.rect.y0) + abs(o.rect.x0 - s.rect.x0) * 0.3))
        if not cands:
            continue   # PN tanpa nama komponen yang jelas → lewati (lebih baik tidak ada daripada salah judul)
        top = cands[0]
        name, rect = top.text, top.rect | s.rect
        # nama dua baris (mis. SWING / ALARM, STARTER / CUT): gabungkan span tepat di atasnya
        above = [o for o in spans if o is not top and LABEL_RE.fullmatch(o.text) and re.search(r"[A-Z]{3}", o.text)
                 and 0 <= top.rect.y0 - o.rect.y1 < 4 and abs(o.rect.x0 - top.rect.x0) < 12]
        if above and (len(name) <= 5 or name in WEAK_NAMES):
            o = min(above, key=lambda o: top.rect.y0 - o.rect.y1)
            name, rect = f"{o.text} {name}", rect | o.rect
        if name in WEAK_NAMES:
            continue
        # nomor relay di atas nama (mis. "R4 / STARTER CUT") → label tambahan supaya "relay starter cut" cocok
        rlab = [o for o in spans if re.fullmatch(r"R\d{1,2}", o.text) and 0 <= rect.y0 - o.rect.y1 < 6
                and abs((o.rect.x0 + o.rect.x1) / 2 - (rect.x0 + rect.x1) / 2) < 25]
        if rlab:
            name = f"{name} (RELAY {rlab[0].text})"
            rect = rect | rlab[0].rect
        anchors.append((name, m.group(1), rect))
    block_names = ("FUSE_BOX", "MC", "MONITOR CONTROLLER", "ECF", "WIPER/LIGHT CONTROLLER", "KEY SW",
                   "GLOW PLUG RELAY", "EC_MOTOR", "EC_DIAL", "EC_ANGLE", "SW_BOX", "LOAD_DUMP_RELAY",
                   "ENG_STOP_SW", "ENG_OIL_PRESSURE_SW", "GND LINE DETAIL1")
    have = {a[0] for a in anchors}
    blocks = []
    for s in spans:
        # hanya label horizontal: teks tegak di dalam fuse box (GLOW PLUG RELAY, ECF, EC_MOTOR) adalah nama sirkuit fuse, bukan komponennya
        if s.text in block_names and s.text not in have and s.size >= 4.5 and s.horizontal:
            blocks.append((s.text, None, s.rect))
            have.add(s.text)
    blocks.sort(key=lambda b: block_names.index(b[0]))
    anchors = blocks + anchors     # blok besar (MC, fuse box, controller) dapat figure sendiri lebih dulu

    figs: list[Figure] = []
    W, H = 620, 440
    for name, pn, rect in anchors:
        c = (rect.tl + rect.br) / 2
        merged = False
        for f in figs:
            core = pymupdf.Rect(f.clip.x0 + W * 0.22, f.clip.y0 + H * 0.22, f.clip.x1 - W * 0.22, f.clip.y1 - H * 0.22)
            if core.contains(c):
                if name not in f.labels:
                    f.labels.append(name)
                if pn and pn not in f.part_numbers:
                    f.part_numbers.append(pn)
                f.anchors.append(rect)
                merged = True
                break
        if merged:
            continue
        clip = fit_clip(c, W, H, prect)
        figs.append(Figure(pno, "component", "", clip, zoom, [rect], [name], [pn] if pn else []))
    for f in figs:
        names = [pretty(n) for n in f.labels]
        f.title = names[0] if len(names) == 1 else f"{names[0]} (+ {', '.join(names[1:4])})"
    return figs


HYD_ANCHORS = [
    r"BOOM CYL\.?", r"ARM CYL\.?", r"BKT CYL\.?", r"SW/MO", r"TR/MO", r"PUMP PQ", r"PUMP FL",
    r"VALVE SHUTTLE", r"PILOT SHUT-OFF", r"SOLENOID VALVE", r"PRIM\.BOOM", r"SEC\.BOOM", r"PRIM\.ARM",
    r"SEC\.ARM", r"PROPEL (?:LH|RH)", r"DIG\. REG\.", r"ARM REG\.", r"RELIEF PRES\.", r"ATT\.CYL",
    r"THREE WAY VALVE", r"ATT\. FLOW CONT\.", r"2ND BREAKER RELIEF", r"BYPASS FLOW CONT\.", r"AUX Pi/SENS",
]
HYD_TITLES = {
    "BOOM CYL": "Silinder Boom", "ARM CYL": "Silinder Arm", "BKT CYL": "Silinder Bucket",
    "SW/MO": "Motor Swing", "TR/MO": "Motor Travel", "PUMP PQ": "Pompa Utama & Regulator (PQ/FL)",
    "PUMP FL": "Pompa Utama & Regulator (PQ/FL)", "VALVE SHUTTLE": "Valve Shuttle",
    "PILOT SHUT-OFF": "Pilot Shut-Off Solenoid Valve", "SOLENOID VALVE": "Solenoid Valve Unit",
    "PRIM.BOOM": "Control Valve — Spool Boom", "SEC.BOOM": "Control Valve — Spool Boom 2",
    "PRIM.ARM": "Control Valve — Spool Arm", "SEC.ARM": "Control Valve — Spool Arm 2",
    "PROPEL LH": "Pilot Valve Travel (Pedal)", "PROPEL RH": "Pilot Valve Travel (Pedal)",
    "DIG. REG.": "Solenoid Valve Unit (Dig. Reg.)", "ARM REG.": "Solenoid Valve Unit (Arm Reg.)",
    "RELIEF PRES.": "Solenoid Valve Unit (Relief Pres.)", "ATT.CYL": "Silinder Attachment",
    "THREE WAY VALVE": "Three Way Valve", "ATT. FLOW CONT.": "Attachment Flow Control",
    "2ND BREAKER RELIEF": "2nd Breaker Relief", "BYPASS FLOW CONT.": "Bypass Flow Control",
    "AUX Pi/SENS": "Aux Pilot / Sensor",
}


# geser jendela crop agar blok komponen utuh (label PUMP PQ/FL ada di bawah simbol pompa)
HYD_OFFSETS = {"PUMP PQ": (-30, -150), "PUMP FL": (-30, -170)}


def components_hydraulic(pno: int, spans: list[Span], prect: pymupdf.Rect, zoom: float, variant: str) -> list[Figure]:
    W, H = 440, 320
    figs: list[Figure] = []
    for s in spans:
        if not any(re.fullmatch(p, s.text) for p in HYD_ANCHORS):
            continue
        key = s.text.rstrip(".") if s.text.endswith("CYL.") else s.text
        title = HYD_TITLES.get(key, pretty(s.text))
        c = (s.rect.tl + s.rect.br) / 2
        dup = next((f for f in figs if f.title == title and abs(((f.clip.tl + f.clip.br) / 2 - c).x) < W * 0.6
                    and abs(((f.clip.tl + f.clip.br) / 2 - c).y) < H * 0.6), None)
        if dup:
            dup.anchors.append(s.rect)
            continue
        near = next((f for f in figs if pymupdf.Rect(f.clip.x0 + W * .25, f.clip.y0 + H * .25, f.clip.x1 - W * .25, f.clip.y1 - H * .25).contains(c)), None)
        if near:
            near.anchors.append(s.rect)
            if s.text not in near.labels:
                near.labels.append(s.text)
            if title not in near.title:
                near.title = f"{near.title} + {title}"
            continue
        dx, dy = HYD_OFFSETS.get(s.text, (0, 0))
        figs.append(Figure(pno, "component", title, fit_clip(c + (dx, dy), W, H, prect), zoom, [s.rect], [s.text]))
    for f in figs:
        f.title = f"{f.title} — Hidrolik {variant}"
    return figs


def connector_cells(pno: int, page: pymupdf.Page, spans: list[Span], zoom: float) -> list[Figure]:
    """Halaman Connector Chart: tiap sel (quad/rect bergaris) = satu konektor; nama di atas, PN housing di bawah."""
    boxes: list[pymupdf.Rect] = []
    for dr in page.get_drawings():
        for it in dr["items"]:
            r = it[1].rect if it[0] == "qu" else it[1] if it[0] == "re" else None
            if r is not None and 40 <= r.width <= 420 and 40 <= r.height <= 420:
                boxes.append(pymupdf.Rect(r))
    side = {}
    for s in spans:
        if "INSIDE OF CAB" in s.text:
            side["in"] = s.rect.y0
        if "OUTSIDE OF CAB" in s.text:
            side["out"] = s.rect.y0
    figs: list[Figure] = []
    seen: set[tuple[int, int, int, int]] = set()
    for cell in sorted(boxes, key=lambda r: (r.y0, r.x0)):
        key = tuple(round(v) for v in cell)
        if key in seen:
            continue
        seen.add(key)
        # sel terkecil: lewati kotak yang memuat kotak lain bernama (mis. bingkai grup)
        inside = [o for o in spans if cell.contains(o.rect)]
        names = [o for o in inside if o.size >= 8 and o.rect.y0 - cell.y0 < 22 and re.search(r"[A-Z]{2}", o.text)
                 and not HOUSING_PN_RE.fullmatch(o.text) and not re.fullmatch(r"[A-Z]{1,3}\d{2}[A-Z]{1,4}", o.text)]
        if not names:
            continue
        name = min(names, key=lambda o: (o.rect.y0, o.rect.x0))
        pns = [o.text for o in inside if HOUSING_PN_RE.fullmatch(o.text) and o.rect.y0 > cell.y0 + cell.height * 0.5]
        housing = [o.text for o in inside if re.fullmatch(r"[A-Z]{1,3}\d{2}[A-Z]{1,4}", o.text)]
        pos = "luar kabin" if side.get("out") and cell.y0 > side["out"] else "dalam kabin"
        clip = pymupdf.Rect(cell.x0 - 4, cell.y0 - 4, cell.x1 + 4, cell.y1 + 4) & page.rect
        f = Figure(pno, "connector", f"Konektor {pretty(name.text)}", clip, max(zoom, 2.6), [name.rect], [name.text], pns[:2])
        f.extra_caption = (f"Connector chart ({pos}), dilihat dari sisi harness. "
                           + (f"Housing: {', '.join(housing)}. " if housing else "")
                           + (f"Part no. konektor: {', '.join(pns)}." if pns else ""))
        figs.append(f)
    # buang sel duplikat bernama sama yang bertumpuk (garis ganda)
    out: list[Figure] = []
    for f in figs:
        if any(g.title == f.title and (g.clip & f.clip).get_area() > 0.6 * f.clip.get_area() for g in out):
            continue
        out.append(f)
    return out


def tiles(pno: int, spans: list[Span], prect: pymupdf.Rect, zoom: float, title: str, cols: int, rows: int) -> list[Figure]:
    figs = []
    ov = 0.08
    tw, th = prect.width / cols, prect.height / rows
    pos_r = ["atas", "tengah", "bawah"] if rows == 3 else ["atas", "bawah"] if rows == 2 else [f"baris {i+1}" for i in range(rows)]
    for r in range(rows):
        for c in range(cols):
            clip = pymupdf.Rect(c * tw - tw * ov, r * th - th * ov, (c + 1) * tw + tw * ov, (r + 1) * th + th * ov) & prect
            labs = labels_in(spans, clip, 400)
            if len(labs) < 12:
                continue
            f = Figure(pno, "tile", f"{title} — bagian {pos_r[r] if r < len(pos_r) else r+1} {c+1}/{cols}", clip, zoom)
            f.labels = labs[:6]
            figs.append(f)
    return figs


# ---------- render & manifest ----------

def render(page: pymupdf.Page, f: Figure) -> tuple[bytes, int, int]:
    zoom = f.zoom
    long_pt = max(f.clip.width, f.clip.height)
    if long_pt * zoom > MAX_LONG_EDGE:
        zoom = MAX_LONG_EDGE / long_pt
    for attempt in range(4):
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=f.clip, colorspace=pymupdf.csGRAY, alpha=False)
        im = Image.frombytes("L", (pix.width, pix.height), pix.samples)
        buf = io.BytesIO()
        im.save(buf, "WEBP", lossless=True, quality=60, method=4)
        data = buf.getvalue()
        if len(data) > MAX_BYTES:
            buf = io.BytesIO()
            im.save(buf, "WEBP", quality=82, method=6)
            data = buf.getvalue()
        if len(data) <= MAX_BYTES:
            f.zoom = zoom
            return data, pix.width, pix.height
        zoom *= 0.85
    f.zoom = zoom
    return data, pix.width, pix.height


def focus_boxes(f: Figure) -> list[list[float]]:
    out = []
    for a in f.anchors:
        r = (a + (-6, -6, 6, 6)) & f.clip
        out.append([round((r.x0 - f.clip.x0) / f.clip.width, 4), round((r.y0 - f.clip.y0) / f.clip.height, 4),
                    round(r.width / f.clip.width, 4), round(r.height / f.clip.height, 4)])
    return out[:8]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--doc-code", required=True)
    ap.add_argument("--doc-name", default=None)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    doc = pymupdf.open(a.pdf)
    doc_name = a.doc_name or f"Circuit Diagram {a.model} ({a.doc_code})"
    model_slug, doc_slug = slug(a.model), slug(f"circuit-diagram-{a.doc_code}")
    os.makedirs(os.path.join(a.out, "assets"), exist_ok=True)
    rows = []
    for page in doc:
        pno = page.number + 1
        spans = page_spans(page)
        prect = page.rect
        zoom = page_zoom(spans)
        title = sheet_title(spans) if any(s.size >= 20 for s in spans) else None
        if title is None:
            # halaman tanpa judul besar (mis. harness kamera): ambil dari nama harness/komponen terbesar
            title = "Camera Harness" if any("CAMERA" in s.text for s in spans) else f"Halaman {pno}"
        figs: list[Figure] = [Figure(pno, "sheet", f"{title} (lembar penuh)", prect, zoom)]
        is_a1 = max(prect.width, prect.height) > 2000
        up = title.upper()
        if "ELECTRICAL CIRCUIT" in up:
            figs += components_electrical(pno, spans, prect, zoom)
        elif "CONNECTOR" in up or any(s.text == "CONNECTOR CHART" for s in spans):
            figs[0].title = "Connector Chart (lembar penuh)"
            figs += connector_cells(pno, page, spans, zoom)
        elif "HYDRAULIC" in up:
            variant = "Optional" if "OPTIONAL" in up else "Standard"
            figs += components_hydraulic(pno, spans, prect, zoom, variant)
        elif is_a1:
            figs += tiles(pno, spans, prect, zoom, title, 4, 3)

        for f in figs:
            if f.kind == "sheet":
                f.labels = [title]
            data, w, h = render(page, f)
            sha = hashlib.sha256(data).hexdigest()
            name = f"p{pno:04d}_{slug(f.kind + '-' + f.title)}_{sha[:8]}.webp"
            storage_path = f"{model_slug}/{doc_slug}/{name}"
            with open(os.path.join(a.out, "assets", name), "wb") as fh:
                fh.write(data)
            inside = labels_in(spans, f.clip, 60 if f.kind != "sheet" else 40)
            # tile: kata kunci hanya dari nama lembar (label acak di dalam tile tidak boleh jadi alias)
            kw = aliases_for(title, f.title) if f.kind in ("tile", "sheet") else aliases_for(*(f.labels + [title, f.title]))
            if f.kind == "connector":
                kw = aliases_for("CONNECTOR") + [w_ for w_ in kw if w_ not in aliases_for("CONNECTOR")]
            pn_raw = list(dict.fromkeys(f.part_numbers))
            caption_parts = []
            if f.extra_caption:
                caption_parts.append(f.extra_caption)
            if f.kind == "component" and pn_raw:
                caption_parts.append("Komponen: " + "; ".join(
                    f"{pretty(n)}" for n in f.labels) + ". Part no. di diagram: " + ", ".join(f"#{p}" for p in pn_raw) + ".")
            if inside:
                caption_parts.append("Label di gambar: " + ", ".join(inside) + ".")
            if title and f.kind != "sheet":
                caption_parts.append(f"Dari lembar: {title}, halaman {pno}.")
            if "ELECTRICAL" in up or f.kind == "connector":
                caption_parts.append(CAUTION)
            rows.append({
                "model": a.model,
                "kategori": KATEGORI,
                "doc_name": doc_name,
                "page_num": pno,
                "fig_code": None,
                "kind": f.kind,
                "title": f.title,
                "caption": " ".join(caption_parts)[:4000],
                "part_numbers": [norm_pn(p) for p in pn_raw],
                "keywords": kw,
                "storage_path": storage_path,
                "width": w,
                "height": h,
                "bytes": len(data),
                "focus": focus_boxes(f) if f.kind in ("component", "connector") else [],
                "source_rect": [round(v, 1) for v in f.clip],
                "source_hash": sha,
                "_file": name,
            })
    rows.sort(key=lambda r: (r["page_num"], {"sheet": 0, "component": 1, "connector": 2, "tile": 3}[r["kind"]], r["title"]))
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
    write_review(a.out, rows, doc_name)
    tot = sum(r["bytes"] for r in rows)
    kinds = {}
    for r in rows:
        kinds[r["kind"]] = kinds.get(r["kind"], 0) + 1
    print(f"{len(rows)} figure, {tot/1048576:.1f} MB, {kinds}")
    return 0


def write_review(out: str, rows: list[dict], doc_name: str) -> None:
    cards = []
    for i, r in enumerate(rows, 1):
        boxes = "".join(
            f'<i style="left:{b[0]*100:.2f}%;top:{b[1]*100:.2f}%;width:{b[2]*100:.2f}%;height:{b[3]*100:.2f}%"></i>'
            for b in r["focus"])
        cards.append(f"""<figure id="f{i}"><div class="img"><img loading="lazy" src="assets/{html.escape(r['_file'])}">{boxes}</div>
<figcaption><b>{i}. {html.escape(r['title'])}</b><span class="k">{r['kind']} · hal. {r['page_num']} · {r['width']}×{r['height']} · {r['bytes']//1024} KB</span>
<span>PN: {html.escape(', '.join(r['part_numbers']) or '—')}</span>
<span>Kata kunci: {html.escape(', '.join(r['keywords']) or '—')}</span>
<details><summary>caption</summary>{html.escape(r['caption'])}</details>
<label><input type="checkbox" data-i="{i}"> OK</label></figcaption></figure>""")
    with open(os.path.join(out, "review.html"), "w") as fh:
        fh.write(f"""<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QA Gambar — {html.escape(doc_name)}</title>
<style>body{{font:14px system-ui;margin:16px;background:#fafaf8;color:#222}}main{{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}}
figure{{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;overflow:hidden}}.img{{position:relative;background:#fff}}img{{width:100%;display:block}}
.img i{{position:absolute;border:2px solid #d97757;border-radius:3px}}figcaption{{padding:8px 10px;display:grid;gap:3px}}.k{{color:#777;font-size:12px}}span{{font-size:12px}}</style>
<h1>{html.escape(doc_name)} — {len(rows)} gambar</h1><p>Cek: terbaca, tidak terbalik, judul & PN sesuai. Kotak oranye = sorotan (overlay UI, bukan bagian gambar).</p>
<main>{''.join(cards)}</main>""")


if __name__ == "__main__":
    raise SystemExit(main())
