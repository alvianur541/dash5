#!/usr/bin/env python3
"""Ekstraksi gambar dari manual teks + gambar (Operational Principle / Workshop / Technical Manual Hitachi).

Berbeda dengan circuit diagram (lembar besar), manual ini A4 dua kolom: teks isi di kiri, gambar + legenda di
kanan/bawah. Gambar dideteksi dari unsur "non-teks-isi": gambar raster, path vektor, dan teks kecil (label,
nomor callout, legenda, kode gambar TDCD-xx-xx-xxx). Unsur yang berdekatan digabung menjadi satu gambar;
teks isi (10 pt) tidak pernah ikut di-crop.

Judul diambil dari daftar isi PDF (Section/Group/Topik) + judul bold terdekat + sub-judul bullet.
Legenda callout (mis. "10- Servo Piston") ikut di-crop dan masuk caption, jadi gambar bisa dibaca mandiri.

  python3 -I extract_manual.py --pdf ZX200-5G_Operational_Principle.pdf --model ZX200-5G \
      --kategori "OPERATIONAL PRINCIPLE" --doc-code TODCD-EN-00 \
      --doc-name "Technical Manual Operational Principle ZX200-5G (TODCD-EN-00)" --out out/zx200-5g-op
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from dataclasses import dataclass, field

import pymupdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from aliases import aliases_for  # noqa: E402
from extract_circuit import Figure, norm_pn, render, slug, write_review  # noqa: E402

HEADER_Y = 92          # di atas ini: judul SECTION/Group + garis ganda
FOOTER_Y = 782         # di bawah ini: garis + kode halaman (T3-1-14)
BODY_SIZE = 9.6        # teks isi 10 pt; label/legenda 8–9 pt
# T… technical, W… workshop, M… operator's manual (MDAA-01-001EN: dua segmen + akhiran bahasa)
FIG_CODE_RE = re.compile(r"^([TWM][A-Z0-9]{2,5}-\d{2}(?:-\d{2})?-\d{3}(?:[A-Z]{1,2})?)$")
LEGEND_RE = re.compile(r"^\s*([0-9]{1,3}|[A-Za-z][A-Za-z0-9]{0,4})\s?-\s+(.+?)\s*$")
PAGE_CODE_RE = re.compile(r"^(?:[TW]\d{1,2}-\d{1,2}-\d{1,3}(?:-\d{1,3})?|\d{1,2}-\d{1,3})$")  # T3-1-14, W2-1-1-3, 1-62
TARGET_FONT_PX = 19.0  # label 8 pt → zoom ≈ 2,4 (A4 lebar penuh ≈ 1430 px)
GAP_X, GAP_Y = 12.0, 20.0


@dataclass
class El:
    rect: pymupdf.Rect
    kind: str            # img | vec | txt
    text: str = ""


@dataclass
class Fig:
    page: int
    rect: pymupdf.Rect
    els: list[El] = field(default_factory=list)


def has_color(page: pymupdf.Page, clip: pymupdf.Rect) -> bool:
    pix = page.get_pixmap(matrix=pymupdf.Matrix(0.6, 0.6), clip=clip)
    s, n = pix.samples, 0
    for i in range(0, len(s) - 2, 9):
        if max(s[i], s[i + 1], s[i + 2]) - min(s[i], s[i + 1], s[i + 2]) > 60:
            n += 1
            if n > 30:
                return True
    return False


STEP_RE = re.compile(r"^(\d{1,3})\.\s+(\S.*)$")
# judul bold generik di Troubleshooting/Workshop ("Measurement:", "Preparation", "Removal") → gabung dengan topik daftar isi
GENERIC_HEAD_RE = re.compile(r"^(Summary|Preparation|Measurement|Measurement Conditions?|Evaluation|Adjustment|Remedy|Procedure|"
                             r"Inspection|Removal|Installation|Disassembly|Assembly|Outline|Notes?|Check|Method|Standard|Procedures|Preparations?|"
                             r"Reference|Specifications?)\s*:?$", re.I)
HEAD_SKIP_RE = re.compile(r"\bweight\s*:|^(CAUTION|DANGER|WARNING|IMPORTANT|NOTE)\b", re.I)
FAULT_RE = re.compile(r"\b(\d{5})(?:\s*(?:to|-)\s*(\d{5}))?")
PROC_KW = [
    (re.compile(r"^Disassembly\b", re.I), ["bongkar", "membongkar", "pembongkaran", "disassembly", "overhaul"]),
    (re.compile(r"^Assembly\b", re.I), ["rakit", "merakit", "perakitan", "pasang kembali", "assembly", "overhaul"]),
    (re.compile(r"^Removal and Installation\b", re.I), ["lepas pasang", "melepas", "membuka", "memasang", "removal", "installation", "turun naik"]),
    (re.compile(r"^Replacement\b", re.I), ["ganti", "penggantian", "replacement"]),
    (re.compile(r"^Structure\b", re.I), ["struktur", "konstruksi", "penampang", "structure"]),
    (re.compile(r"^Dimensions?\b", re.I), ["dimensi", "ukuran", "dimension"]),
]
GROUP_KW = [
    (re.compile(r"Maintenance Standard", re.I), ["standar perawatan", "maintenance standard", "batas keausan", "limit keausan", "batas pakai", "ukuran standar"]),
    (re.compile(r"Tightening", re.I), ["torsi", "torque", "momen pengencangan", "kekencangan baut", "tightening"]),
    (re.compile(r"Bleeding Air", re.I), ["buang angin", "bleeding", "air bleeding", "membuang udara"]),
    (re.compile(r"Pressure Release", re.I), ["buang tekanan", "pressure release", "release tekanan"]),
    (re.compile(r"Performance Test|Engine Test|Machine Performance", re.I), ["tes performa", "performance test", "pengukuran", "ukur", "cara ukur", "cara mengukur"]),
    (re.compile(r"Component Test", re.I), ["tes komponen", "component test", "cek tekanan", "ukur tekanan", "setting tekanan", "set pressure", "pengukuran"]),
    (re.compile(r"Adjustment", re.I), ["setel", "penyetelan", "adjustment", "kalibrasi"]),
    (re.compile(r"Monitor|Service Menu", re.I), ["layar monitor", "menu service", "service menu", "monitor"]),
    (re.compile(r"Troubleshooting|Diagnos", re.I), ["troubleshooting", "diagnosa", "trouble"]),
    (re.compile(r"Air Conditioner", re.I), ["ac", "air conditioner", "aircon"]),
    # Operator's Manual
    (re.compile(r"^MAINTENANCE", re.I), ["perawatan", "maintenance", "servis berkala", "perawatan berkala"]),
    (re.compile(r"Greas|Lubricat", re.I), ["grease", "gemuk", "pelumasan", "titik grease", "greasing"]),
    (re.compile(r"DRIVING THE MACHINE", re.I), ["mengemudi", "jalan", "travel", "driving"]),
    (re.compile(r"OPERATING THE MACHINE", re.I), ["mengoperasikan", "operasi", "operating"]),
    (re.compile(r"OPERATING THE ENGINE", re.I), ["menghidupkan mesin", "start engine", "mematikan mesin"]),
    (re.compile(r"TRANSPORTING", re.I), ["transportasi", "angkut", "naik trailer", "loading", "transport"]),
    (re.compile(r"SAFETY SIGNS", re.I), ["stiker safety", "safety sign", "decal", "label keselamatan"]),
    (re.compile(r"SPECIFICATIONS", re.I), ["spesifikasi", "dimensi", "specification"]),
]


def good_head(h: str) -> bool:
    """Manual prosedur: judul bold yang sebenarnya catatan ("Bleed air … (Refer to W1-4-1.)", "ZX210K-5G: 4880 kg",
    "Be careful as …") bukan judul."""
    h = h.strip()
    return (len(re.sub(r"\([^)]*\)", "", h).split()) <= 7 and "." not in h
            and not re.search(r"\b(kg|lb|Refer|IMPORTANT|NOTE|CAUTION|careful|premise|when|if)\b|^ZX\d|\d+\s*mm\b", h, re.I)
            # kalimat perintah ("Turn shafts …", "Insert bushings …") = isi langkah, bukan judul
            and not re.match(r"^(Turn|Insert|Attach|Install|Remove|Apply|Fit|Place|Put|Tighten|Loosen|Connect|Disconnect|Check|"
                             r"Make|Use|Do|Hoist|Clean|Fill|Measure|Set|Push|Pull|Align|Be|Keep|Rotate|Raise|Lower|Secure|"
                             r"Wipe|Coat|Press|Drive|Slide|Hold|Move|Start|Stop|Operate|Release|Bleed|Mark|Confirm|Replace)\b", h))


def page_steps(page: pymupdf.Page) -> list[tuple[pymupdf.Rect, int, str]]:
    """Langkah bernomor ("33. Remove bearing nut (9) …") beserta posisinya, dengan baris lanjutan."""
    out: list[tuple[pymupdf.Rect, int, str]] = []
    for b in page.get_text("dict")["blocks"]:
        if b["type"] != 0:
            continue
        cur = None
        for ln in b["lines"]:
            sp = [x for x in ln["spans"] if x["text"].strip()]
            if not sp:
                continue
            t = re.sub(r"\s+", " ", "".join(x["text"] for x in ln["spans"]).replace("\t", " ")).strip()
            r = pymupdf.Rect(ln["bbox"])
            if r.y1 <= HEADER_Y or r.y0 >= FOOTER_Y or max(x["size"] for x in sp) < BODY_SIZE:
                cur = None
                continue
            m = STEP_RE.match(t)
            if m:
                cur = [r, int(m.group(1)), m.group(2)]
                out.append(cur)  # type: ignore[arg-type]
            elif cur is not None and r.x0 > cur[0].x0 + 4 and abs(r.y0 - cur[0].y1) < 6 and len(cur[2]) < 400:
                cur[0] = cur[0] | r
                cur[2] = f"{cur[2]} {t}"
            else:
                cur = None
    return [(r, n, t) for r, n, t in out]


def step_for(f: Fig, steps: list[tuple[pymupdf.Rect, int, str]], carry_step: tuple[int, str] | None) -> tuple[int, str] | None:
    """Langkah yang dijelaskan gambar: langkah terakhir di atasnya pada kolom yang sama, kalau tidak ada →
    langkah terakhir di kolom kiri (alur baca), kalau tidak ada → langkah terakhir halaman sebelumnya."""
    same = [s for s in steps if s[0].y1 <= f.rect.y0 + 12 and min(s[0].x1, f.rect.x1) - max(s[0].x0, f.rect.x0) > 20]
    if same:
        s = max(same, key=lambda s: s[0].y1)
        return s[1], s[2]
    left = [s for s in steps if s[0].x1 <= f.rect.x0 + 20]
    if left:
        s = max(left, key=lambda s: (s[0].x0 // 150, s[0].y1))
        return s[1], s[2]
    return carry_step


def short_step(t: str, n: int = 110) -> str:
    t = re.sub(r"\s*\((?:Refer to|See)[^)]*\)\.?", "", t).strip().rstrip(".")
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0] + "…"


def fault_codes(*texts: str) -> list[str]:
    out: list[str] = []
    for t in texts:
        if not re.search(r"fault code", t, re.I):
            continue
        for a, b in FAULT_RE.findall(t):
            lo, hi = int(a), int(b or a)
            for c in range(lo, min(hi, lo + 20) + 1):
                if str(c) not in out:
                    out.append(str(c))
    return out


SECTION_LABEL_RE = re.compile(r"^(Section\s+[A-Z]{1,2}\s?-\s?[A-Z]{1,2}|View\s+[A-Z]|Detail\s+[A-Z])$")


def figure_caption_line(f: Fig) -> str | None:
    """Teks label di paling atas gambar (mis. "Front Attachment / Swing Pilot Valve", "Section C-C")."""
    secs = [e.text.strip() for e in f.els if e.kind == "txt" and SECTION_LABEL_RE.match(e.text.strip())]
    if secs:
        return ", ".join(dict.fromkeys(secs))
    gfx = [e.rect.y0 for e in f.els if e.kind in ("img", "vec") and e.rect.get_area() > 400]
    if not gfx:
        return None
    top = min(gfx)
    lines = sorted((e for e in f.els if e.kind == "txt" and e.rect.y1 <= top + 2 and len(e.text.split()) >= 2
                    and re.search(r"[A-Za-z]{3}", e.text) and not LEGEND_RE.match(e.text) and not FIG_CODE_RE.match(e.text)),
                   key=lambda e: (e.rect.y0, e.rect.x0))
    if not lines:
        return None
    first = lines[0]
    txt = first.text.strip()
    nxt = [e for e in f.els if e.kind == "txt" and e is not first and abs(e.rect.x0 - first.rect.x0) < 3
           and 0 < e.rect.y0 - first.rect.y1 < 8]
    if nxt and (txt.endswith("/") or txt.endswith("-") or len(txt) < 30):
        txt = f"{txt} {nxt[0].text.strip()}"
    txt = re.sub(r"\s+", " ", txt)
    # label judul gambar itu pendek; kalimat ("Current flows through …") bukan judul
    if len(txt.split()) > 7 or re.search(r"\b(is|are|flows?|consists?|acts?|moves?)\b", txt):
        return None
    return txt[:80]


def toc_index(doc: pymupdf.Document) -> dict[int, tuple[str, str, str]]:
    toc = doc.get_toc()
    out: dict[int, tuple[str, str, str]] = {}
    cur = ["", "", ""]
    i = 0
    for pno in range(1, doc.page_count + 1):
        while i < len(toc) and toc[i][2] <= pno:
            lvl, title, _ = toc[i]
            if 1 <= lvl <= 3:
                cur[lvl - 1] = title.strip()
                for j in range(lvl, 3):
                    cur[j] = ""
            i += 1
        out[pno] = (cur[0], cur[1], cur[2])
    return out


def clean_group(g: str) -> str:
    return re.sub(r"^Group\s+\d+\s+", "", g).strip()


def page_elements(page: pymupdf.Page) -> tuple[list[El], list[tuple[float, str, bool]], str, str]:
    """Unsur gambar, daftar judul (y, teks, bullet?), kode halaman, teks isi."""
    els: list[El] = []
    heads: list[tuple[float, str, bool]] = []
    body: list[str] = []
    page_code = ""
    skip_next: set[int] = set()
    W = page.rect.width
    for info in page.get_image_info():
        r = pymupdf.Rect(info["bbox"]) & page.rect
        if r.y1 > HEADER_Y and r.y0 < FOOTER_Y and r.width > 8 and r.height > 8:
            els.append(El(r, "img"))
    for dr in page.get_drawings():
        r = pymupdf.Rect(dr["rect"])
        if r.y1 <= HEADER_Y or r.y0 >= FOOTER_Y:
            continue
        if r.height < 2.5 and r.width > W * 0.6:      # garis pemisah
            continue
        if r.width < 0.5 and r.height < 0.5:
            continue
        els.append(El(r, "vec"))
    blocks = page.get_text("dict")["blocks"]
    all_lines = [(pymupdf.Rect(ln["bbox"]), "".join(x["text"] for x in ln["spans"]).replace("\t", " ").strip(), ln)
                 for b in blocks if b["type"] == 0 for ln in b["lines"]]
    for b in blocks:
        if b["type"] != 0:
            continue
        for line in b["lines"]:
            spans = [s for s in line["spans"] if s["text"].strip()]
            if not spans:
                continue
            text = "".join(s["text"] for s in line["spans"]).replace("\t", " ").strip()
            r = pymupdf.Rect(line["bbox"])
            s0 = spans[0]
            if r.y0 >= FOOTER_Y:
                if PAGE_CODE_RE.match(text):
                    page_code = text
                continue
            if r.y1 <= HEADER_Y:
                continue
            bold = bool(s0["flags"] & 16) or "Bold" in s0["font"]
            size = max(s["size"] for s in spans)
            if id(line) in skip_next:
                continue
            idx = b["lines"].index(line)
            rest = [ln for ln in b["lines"][idx + 1:] if "".join(x["text"] for x in ln["spans"]).strip()]
            rest_txt = ["".join(x["text"] for x in ln["spans"]).replace("\t", " ").strip() for ln in rest]
            if "Wingdings" in s0["font"]:
                # sub-judul bullet = blok pendek (≤ 2 baris, ≤ 80 huruf); bullet panjang = kalimat isi
                t = re.sub(r"^[^\w(]+", "", text).strip()
                # lanjutan judul berhenti di langkah bernomor ("1. When ...") atau bullet berikutnya
                cut = next((k for k, lt in enumerate(rest_txt) if re.match(r"^(\d+\.|[\ue000-\uf8ff])", lt)), len(rest))
                rest, rest_txt = rest[:cut], rest_txt[:cut]
                full = " ".join([t] + rest_txt).strip()
                if full.count("(") > full.count(")") and not rest:
                    # lanjutan judul bullet kadang di blok lain, tepat di bawahnya
                    tx0 = pymupdf.Rect(spans[-1]["bbox"]).x0 if len(spans) > 1 else r.x0
                    cont = [(rr, tt, ln) for rr, tt, ln in all_lines if tt and abs(rr.x0 - tx0) < 20 and -1.5 <= rr.y0 - r.y1 < 4 and rr.y0 > r.y0 + 2]
                    if cont:
                        full = f"{full} {cont[0][1]}"
                        skip_next.add(id(cont[0][2]))
                full = re.sub(r"[\ue000-\uf8ff]", " ", full)
                full = re.sub(r"\s+", " ", full).strip()
                sentence = (re.search(r"\b(is|are|was|were|will|be|by|when|if|flows|consists|acts|moves|generates|generating|routed|returns|opens|closes|becomes|turns|operates|applied|released|increases|decreases|shifted|pushed)\b", full)
                            or full.endswith((".", ","))
                            or (":" in full and len(full.split(":", 1)[1].split()) > 5)
                            or len(re.sub(r"\([^)]*\)", "", full).split()) > 9)
                if len(rest) <= 2 and len(full) <= 110 and t[:1].isupper() and not sentence:
                    heads.append((r.y0, full, True))
                    for ln in rest[:2]:
                        skip_next.add(id(ln))
                else:
                    body.append(t)
                continue
            if bold and size >= 9.9 and not re.fullmatch(r"[\d\s.]+", text):
                # judul bold bisa terlipat 2–3 baris dalam satu blok
                parts = [text]
                for ln, lt in zip(rest[:2], rest_txt[:2]):
                    sp = [x for x in ln["spans"] if x["text"].strip()]
                    if sp and ((sp[0]["flags"] & 16) or "Bold" in sp[0]["font"]) and sp[0]["size"] >= 9.9:
                        parts.append(lt)
                        skip_next.add(id(ln))
                    else:
                        break
                head = " ".join(parts)
                if (len(head) <= 120 and head[:1].isupper() and not head.endswith(".")
                        and not HEAD_SKIP_RE.search(head) and not STEP_RE.match(head)):
                    heads.append((r.y0, head, False))
                    continue
            if "HCMChar" in s0["font"]:          # ikon NOTE/IMPORTANT + teks catatan
                body.append(re.sub(r"^\W+", "", text))
                continue
            if size >= BODY_SIZE:
                body.append(text)
                continue
            els.append(El(r, "txt", text))
    return els, heads, page_code, " ".join(body)


def cluster(els: list[El]) -> list[Fig]:
    n = len(els)
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    grown = [e.rect + (-GAP_X / 2, -GAP_Y / 2, GAP_X / 2, GAP_Y / 2) for e in els]
    order = sorted(range(n), key=lambda i: grown[i].x0)
    for a_i, i in enumerate(order):
        gi = grown[i]
        for j in order[a_i + 1:]:
            gj = grown[j]
            if gj.x0 > gi.x1:
                break
            if gi.intersects(gj):
                ri, rj = find(i), find(j)
                if ri != rj:
                    parent[rj] = ri
    groups: dict[int, list[El]] = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(els[i])
    figs = []
    for g in groups.values():
        r = pymupdf.Rect(g[0].rect)
        for e in g[1:]:
            r |= e.rect
        figs.append(Fig(0, r, g))
    return figs


def is_figure(f: Fig) -> bool:
    imgs = [e for e in f.els if e.kind == "img"]
    vecs = [e for e in f.els if e.kind == "vec"]
    if f.rect.width < 70 or f.rect.height < 45:
        return False
    if imgs and max(e.rect.get_area() for e in imgs) > 2500:
        return True
    return len(vecs) >= 6 and sum(e.rect.width + e.rect.height for e in vecs) > 300


KEY_ONLY_RE = re.compile(r"^\s*([0-9]{1,3}|[A-Za-z][A-Za-z0-9]{0,4})\s?-\s*$")
CALLOUT_RE = re.compile(r"^([0-9]{1,3}|[a-z])$")


def legend_pairs(els: list[El]) -> list[tuple[str, str, pymupdf.Rect]]:
    """Entri legenda "10- Servo Piston": satu baris, atau kunci "10-" dan nama sebagai span terpisah sebaris."""
    txt = [e for e in els if e.kind == "txt"]
    out = []
    used: set[int] = set()
    for i, e in enumerate(txt):
        m = LEGEND_RE.match(e.text)
        if m and not FIG_CODE_RE.match(e.text) and len(m.group(2)) > 1:
            out.append((m.group(1), m.group(2), e.rect))
            continue
        k = KEY_ONLY_RE.match(e.text)
        if not k:
            continue
        cands = [(j, o) for j, o in enumerate(txt) if j != i and j not in used and abs(o.rect.y0 - e.rect.y0) < 2.5
                 and 0 <= o.rect.x0 - e.rect.x1 < 30 and not KEY_ONLY_RE.match(o.text)]
        if cands:
            j, o = min(cands, key=lambda c: c[1].rect.x0)
            used.add(j)
            name = o.text
            # nama legenda dua baris ("Components Related with / Rear Tray")
            nxt = [q for q in txt if abs(q.rect.x0 - o.rect.x0) < 2 and 0 < q.rect.y0 - o.rect.y1 < 3 and not KEY_ONLY_RE.match(q.text)
                   and not LEGEND_RE.match(q.text)
                   # baris berikut punya kunci sendiri di kirinya → itu entri baru, bukan lanjutan nama
                   and not any(KEY_ONLY_RE.match(k.text) and abs(k.rect.y0 - q.rect.y0) < 2.5 and 0 <= q.rect.x0 - k.rect.x1 < 30
                               for k in txt)]
            if nxt:
                name = f"{name} {nxt[0].text}"
            out.append((k.group(1), name.strip(), e.rect | o.rect))
    return out


def callouts(f: Fig) -> set[str]:
    return {e.text.strip() for e in f.els if e.kind == "txt" and CALLOUT_RE.match(e.text.strip())}


def attach_orphans(figs: list[Fig], others: list[Fig]) -> None:
    """Kode gambar di kanan bawah, legenda di bawah, label lepas → gabung ke gambar terdekat."""
    for o in others:
        best, bd = None, 1e9
        for f in figs:
            below = o.rect.y0 >= f.rect.y1 - 6 and o.rect.y0 - f.rect.y1 <= 80
            beside = o.rect.y0 < f.rect.y1 + 4 and o.rect.y1 > f.rect.y0 - 4
            hgap = max(0.0, max(f.rect.x0 - o.rect.x1, o.rect.x0 - f.rect.x1))
            if below and hgap <= 40:
                d = o.rect.y0 - f.rect.y1 + hgap
            elif beside and hgap <= 130:
                d = hgap + 5
            else:
                continue
            if d < bd:
                best, bd = f, d
        if best is not None:
            best.els += o.els
            best.rect |= o.rect


def figure_title(f: Fig, heads: list[tuple[float, str, bool]], carry: dict, toc: tuple[str, str, str]) -> tuple[str, str]:
    above = [h for h in heads if h[0] < f.rect.y0 + 25]
    topic = next((h[1] for h in reversed(above) if not h[2]), carry.get("topic") or toc[2] or clean_group(toc[1]))
    bullet = next((h[1] for h in reversed(above) if h[2]), None)
    if bullet is None and not any(not h[2] for h in above):
        bullet = carry.get("bullet")
    topic_idx = max((i for i, h in enumerate(above) if not h[2]), default=-1)
    bullet_idx = max((i for i, h in enumerate(above) if h[2]), default=-1)
    if topic_idx > bullet_idx and bullet_idx >= 0:
        bullet = None                       # bullet milik topik sebelumnya
    topic = topic.rstrip(":").strip()
    if GENERIC_HEAD_RE.match(topic) and (toc[2] or toc[1]):
        topic = f"{toc[2] or clean_group(toc[1])} — {topic}"
    parts = [topic]
    if bullet and bullet.lower() != topic.lower():
        parts.append(bullet)
    return " — ".join(parts), clean_group(toc[1])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--kategori", required=True)
    ap.add_argument("--doc-code", required=True)
    ap.add_argument("--doc-name", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--pages", default="", help="mis. 15-30 (uji cepat)")
    ap.add_argument("--skip-sections", default="", help="regex judul bab (daftar isi level 1) yang dilewati")
    ap.add_argument("--skip-title", default="", help="regex judul/topik yang dilewati (mis. model lain di manual multi-model)")
    ap.add_argument("--skip-groups", default="", help="regex nama Group yang dilewati (mis. duplikat manual lain)")
    ap.add_argument("--steps", action="store_true", help="manual prosedur (Workshop): judul memuat langkah bernomor")
    ap.add_argument("--clean-heads", action="store_true", help="buang judul bold yang sebenarnya catatan (otomatis dengan --steps)")
    a = ap.parse_args()

    doc = pymupdf.open(a.pdf)
    toc = toc_index(doc)
    model_slug, doc_slug = slug(a.model), slug(f"{a.kategori}-{a.doc_code}")
    os.makedirs(os.path.join(a.out, "assets"), exist_ok=True)
    rng = range(1, doc.page_count + 1)
    if a.pages:
        lo, hi = (int(x) for x in a.pages.split("-"))
        rng = range(lo, hi + 1)
    # manual teknis: hanya bab "SECTION n …"; manual operator tidak punya SECTION → pakai --skip-sections
    has_sections = any(lvl == 1 and t.upper().startswith("SECTION") for lvl, t, _ in doc.get_toc())
    rows, carry = [], {}
    carry_step: tuple[int, str] | None = None
    for pno in rng:
        page = doc[pno - 1]
        if page.rect.width > page.rect.height:      # sampul lipat
            continue
        # safety/introduction (pictogram umum) & lampiran → hanya isi SECTION
        if has_sections and not toc[pno][0].upper().startswith("SECTION"):
            continue
        if a.skip_sections and re.search(a.skip_sections, toc[pno][0], re.I):
            continue
        if a.skip_groups and re.search(a.skip_groups, toc[pno][1], re.I):
            continue
        if toc[pno][2] != toc.get(pno - 1, ("", "", ""))[2]:
            carry_step = None
        if toc[pno][:2] != toc.get(pno - 1, ("", "", ""))[:2]:
            carry = {}                      # bab/group baru: judul halaman sebelumnya tidak berlaku
        steps = page_steps(page) if a.steps else []
        els, heads, page_code, body = page_elements(page)
        if a.steps or a.clean_heads:
            heads = [h for h in heads if good_head(h[1])]
        clusters = cluster(els)
        figs = [f for f in clusters if is_figure(f)]
        attach_orphans(figs, [c for c in clusters if not is_figure(c)])
        figs.sort(key=lambda f: (f.rect.y0, f.rect.x0))
        page_legend = {k: n for k, n, _ in legend_pairs(els)}
        sec, grp, top = toc[pno]
        for i, f in enumerate(figs, 1):
            f.page = pno
            main, ctx = figure_title(f, heads, carry, toc[pno])
            sub = figure_caption_line(f)
            if sub and sub.lower() not in main.lower():
                main = f"{main} — {sub}"
            if not main.strip():
                main = (top or clean_group(grp) or sec).title() if (top or grp or sec).isupper() else (top or clean_group(grp) or sec)
            if a.skip_title and re.search(a.skip_title, f"{main} {top}", re.I):
                continue
            step = step_for(f, steps, carry_step) if a.steps else None
            if step:
                main = f"{main} — langkah {step[0]}: {short_step(step[1])}"
            title = (f"{main} ({ctx})" if ctx and ctx.lower() not in main.lower() else main)[:200]
            own = [(k, n) for k, n, _ in legend_pairs(f.els)]
            co = callouts(f)
            # legenda bersama di bawah halaman: ambil entri yang nomornya ada di gambar ini
            legend = own + [(k, n) for k, n in page_legend.items() if k in co and k not in {x[0] for x in own}]
            legend.sort(key=lambda kv: (0, int(kv[0])) if kv[0].isdigit() else (1, kv[0]))
            codes = [m.group(1) for e in f.els if e.kind == "txt" for m in [FIG_CODE_RE.match(e.text)] if m]
            fig_code = codes[0] if codes else None
            if not fig_code and len(figs) > 1:
                title_suffix = f" [{i}/{len(figs)}]"
            else:
                title_suffix = ""
            clip = (f.rect + (-6, -6, 6, 6)) & page.rect
            fobj = Figure(pno, "component", title + title_suffix, clip, 2.0)
            sizes = [8.0]
            zoom = max(2.0, min(3.2, TARGET_FONT_PX / min(sizes)))
            fobj.zoom = zoom
            data, w, h = render(page, fobj, color=has_color(page, clip))
            sha = hashlib.sha256(data).hexdigest()
            name = f"p{pno:04d}_{slug(fobj.title)}_{sha[:8]}.webp"
            with open(os.path.join(a.out, "assets", name), "wb") as fh:
                fh.write(data)
            labels = [e.text for e in f.els if e.kind == "txt" and not LEGEND_RE.match(e.text)
                      and not FIG_CODE_RE.match(e.text) and re.search(r"[A-Za-z]{2}", e.text)]
            layout = "layout" in grp.lower()
            keywords = aliases_for(title, top, clean_group(grp), f"{clean_group(grp)} {title}")
            if layout:
                # gambar letak komponen: nama di legenda = komponen yang bisa dicari letaknya
                names = [re.sub(r"\s*\(Refer to [^)]*\)\.?", "", n).strip() for _, n in legend]
                keywords = (["letak komponen", "lokasi komponen"] + [n for n in names if n]
                            + keywords + aliases_for(*names))
            for rx, kws in PROC_KW:
                if rx.search(top or "") or rx.search(main):
                    keywords += kws
            for rx, kws in GROUP_KW:
                if rx.search(f"{sec} {grp} {top}"):
                    keywords += kws
            fc = fault_codes(top, main)
            for c in fc:
                keywords += [c, f"fault code {c}", f"kode error {c}", f"error code {c}"]
            stools = re.findall(r"\bST\s?(\d{4})\b", " ".join([step[1] if step else "", *labels]))
            for t in dict.fromkeys(stools):
                keywords += [f"ST {t}", f"ST{t}", "special tool", "alat khusus"]
            keywords = list(dict.fromkeys(k for k in keywords if k))
            caption = []
            if legend:
                caption.append("Legenda: " + "; ".join(f"{k}- {v}" for k, v in legend) + ".")
            if labels:
                caption.append("Label: " + ", ".join(dict.fromkeys(labels)) + ".")
            if step:
                caption.append(f"Langkah {step[0]}: {step[1]}")
            caption.append(f"{sec} › {grp}{' › ' + top if top else ''}, halaman {page_code or pno}.")
            if body:
                caption.append("Teks halaman: " + body[:900])
            rows.append({
                "model": a.model, "kategori": a.kategori, "doc_name": a.doc_name, "page_num": pno,
                "fig_code": fig_code, "kind": "component", "title": fobj.title,
                "caption": " ".join(caption)[:4000],
                "part_numbers": [], "keywords": keywords[:60],
                "storage_path": f"{model_slug}/{doc_slug}/{name}", "width": w, "height": h, "bytes": len(data),
                "focus": [], "source_rect": [round(v, 1) for v in clip], "source_hash": sha, "_file": name,
                "legend": ("; ".join(f"{k}- {v}" for k, v in legend))[:2000] or None,
                "_page_code": page_code, "_legend": len(legend),
            })
        if steps:
            last = max(steps, key=lambda s: (s[0].x0 // 150, s[0].y1))
            carry_step = (last[1], last[2])
        # judul terakhir halaman ini berlanjut ke halaman berikut (topik panjang 2–4 halaman)
        tops = [h for h in heads if not h[2]]
        bul = [h for h in heads if h[2]]
        if tops:
            carry = {"topic": tops[-1][1], "bullet": None}
        if bul and (not tops or bul[-1][0] > tops[-1][0]):
            carry["bullet"] = bul[-1][1]
        if toc[pno][2] and (pno == 1 or toc[pno][2] != toc.get(pno - 1, ("", "", ""))[2]) and not tops:
            carry = {"topic": toc[pno][2], "bullet": None}
    # judul kembar (mis. beberapa potongan "5-Spool Section") → bedakan dengan kode gambar / halaman
    seen: dict[str, int] = {}
    for r in rows:
        seen[r["title"]] = seen.get(r["title"], 0) + 1
    for r in rows:
        if seen[r["title"]] > 1:
            r["title"] = f"{r['title']} · {r['fig_code'] or 'hal. ' + (r['_page_code'] or str(r['page_num']))}"[:200]
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
    write_review(a.out, rows, a.doc_name)
    print(f"{len(rows)} gambar dari {len(set(r['page_num'] for r in rows))} halaman, "
          f"{sum(r['bytes'] for r in rows)/1048576:.1f} MB, dengan kode gambar: {sum(1 for r in rows if r['fig_code'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
