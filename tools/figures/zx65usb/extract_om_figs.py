"""Extract figures from Hitachi Technical Manual (TODAGF0 / TTDAGF0) PDFs -> webp + JSON metadata.

Usage: python3 -I extract_manual.py <pdf> <kategori> <doc_name> <doc_slug> <out_dir>
"""
import sys, re, json, hashlib, io, os, collections
import pymupdf
from PIL import Image

PDF, KAT, DOC, SLUG, OUT = sys.argv[1:6]
MODEL = 'ZX65USB-5A'
os.makedirs(OUT, exist_ok=True)

FIG = re.compile(r'^(?:[A-Z][A-Z0-9]{1,5}-\d{2}-\d{3}[A-Z]?|[A-Z]{1,4}-\d{3,4}[A-Z]?)$')
PAGE_LBL = re.compile(r'^(S|\d{1,2})-\d{1,3}$')
LEG_TOK = re.compile(r'^(\d{1,2}|[a-z])-\s*(.*)$')
ZOOM = 2.4

KW_RULES = [
    (r'maintenance|replace|change|check|clean', ['perawatan', 'servis', 'maintenance', 'cara ganti', 'cara cek']),
    (r'grease|greasing', ['grease', 'pelumasan', 'gemuk', 'titik grease']),
    (r'oil|filter', ['oli', 'filter', 'ganti oli', 'ganti filter']),
    (r'fuel|water separator', ['solar', 'bahan bakar', 'fuel', 'water separator']),
    (r'coolant|radiator|fan belt', ['coolant', 'air radiator', 'radiator', 'fan belt', 'tali kipas']),
    (r'battery|fuse', ['aki', 'baterai', 'sekring', 'fuse']),
    (r'track sag|track', ['kekencangan track', 'track kendor', 'rantai', 'track']),
    (r'air cleaner|breather', ['saringan udara', 'air cleaner']),
    (r'operator.s station|lever|pedal|switch|seat|cab', ['kabin', 'tuas', 'pedal', 'switch', 'kontrol operator']),
    (r'safety|danger|warning', ['keselamatan', 'safety', 'bahaya']),
    (r'transport|trailer|lifting', ['transportasi', 'naik trailer', 'angkut unit']),
    (r'driving|travel', ['jalan', 'mengemudikan unit', 'travel']),
    (r'operating the engine|start|stop', ['start engine', 'menghidupkan mesin', 'mematikan mesin']),
    (r'operating the machine|attachment|breaker', ['mengoperasikan unit', 'cara operasi', 'attachment']),
    (r'performance test|operational performance', ['tes performa', 'performance test', 'pengukuran', 'ukur', 'cara ukur', 'cara mengukur']),
    (r'component test', ['tes komponen', 'component test']),
    (r'pressure|relief', ['tekanan', 'cek tekanan', 'ukur tekanan', 'setting tekanan']),
    (r'speed|time', ['kecepatan', 'waktu', 'ukur kecepatan']),
    (r'troubleshooting', ['troubleshooting', 'gejala', 'kerusakan', 'penyebab', 'diagnosa']),
    (r'component layout', ['letak komponen', 'lokasi komponen', 'posisi komponen', 'di mana letak']),
    (r'electric|harness|wiring|connector|fuse|relay', ['kelistrikan', 'listrik', 'wiring', 'kabel']),
    (r'monitor|service menu|fault code|error', ['monitor', 'kode error', 'fault code', 'service menu']),
    (r'pump', ['pompa', 'pompa hidrolik', 'main pump']),
    (r'swing', ['swing', 'putar', 'motor swing']),
    (r'travel', ['travel', 'jalan', 'motor travel']),
    (r'control valve|valve', ['katup', 'valve']),
    (r'cylinder', ['silinder', 'cylinder']),
    (r'sensor', ['sensor']),
    (r'solenoid', ['solenoid']),
    (r'controller|\bmc\b|ecf|ecm', ['kontroler', 'controller']),
    (r'engine', ['engine', 'mesin']),
    (r'pilot', ['pilot', 'tekanan pilot']),
    (r'air condition', ['ac', 'air conditioner', 'pendingin kabin']),
    (r'specification', ['spesifikasi', 'dimensi unit']),
    (r'operational principle|outline|system', ['cara kerja', 'prinsip kerja', 'fungsi']),
    (r'regenerat', ['regenerasi', 'regenerative']),
    (r'boom', ['boom']), (r'\barm\b', ['arm']), (r'bucket', ['bucket']),
]


def lines_of(page):
    out = []
    for b in page.get_text('dict')['blocks']:
        if b['type'] != 0:
            continue
        for l in b['lines']:
            sp = [s for s in l['spans'] if s['text'].strip()]
            if not sp:
                continue
            txt = re.sub(r'\s+', ' ', ' '.join(s['text'] for s in sp)).strip()
            size = max(s['size'] for s in sp)
            bold = any('Bold' in s['font'] for s in sp)
            out.append(dict(r=pymupdf.Rect(l['bbox']), t=txt, size=round(size, 1), bold=bold))
    return out


def hov(r, x0, x1):
    return min(r.x1, x1) - max(r.x0, x0)


def slugify(s, n=50):
    s = re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
    return s[:n].strip('-')


def legend_from(ls):
    rows = collections.defaultdict(list)
    for l in ls:
        rows[round(l['r'].y0 / 3)].append(l)
    items = []  # dict(tok, name, x)
    for key in sorted(rows):
        row = sorted(rows[key], key=lambda l: l['r'].x0)
        i = 0
        while i < len(row):
            l = row[i]
            m = LEG_TOK.match(l['t'])
            if m and m.group(2):
                items.append(dict(tok=m.group(1), name=m.group(2), x=l['r'].x0 + 15)); i += 1; continue
            if m and not m.group(2):
                nxt = row[i + 1] if i + 1 < len(row) and not LEG_TOK.match(row[i + 1]['t']) else None
                items.append(dict(tok=m.group(1), name=nxt['t'] if nxt else '', x=nxt['r'].x0 if nxt else l['r'].x0 + 15))
                i += 2 if nxt else 1; continue
            # continuation of the nearest item by x
            cands = [it for it in items if abs(it['x'] - l['r'].x0) < 8]
            if cands:
                cands[-1]['name'] = (cands[-1]['name'] + ' ' + l['t']).strip()
            i += 1
    seen, out = set(), []
    for it in items:
        k = (it['tok'], it['name'])
        if it['name'] and k not in seen:
            seen.add(k); out.append(f"{it['tok']}- {it['name']}")
    return out


doc = pymupdf.open(PDF)
figs = []
last_heading = ''
title_count = collections.Counter()
for pno in range(len(doc)):
    page = doc[pno]
    if page.rect.width > 700:
        continue
    L = lines_of(page)
    lbl = next((l['t'] for l in L if PAGE_LBL.match(l['t']) and l['r'].y0 > 770), None)
    if not lbl:
        continue
    sec = next((l['t'] for l in L if l['r'].y1 < 92 and l['size'] >= 13 and l['bold']), '')
    if sec in ('CONTENTS', 'INDEX', ''):
        continue
    grp = ''
    boxes = [pymupdf.Rect(b['bbox']) for b in page.get_text('dict')['blocks'] if b['type'] == 1 and (b['bbox'][2] - b['bbox'][0]) < 30]
    grp_name = re.sub(r'^Group \d+\s*', '', grp)
    body = [l for l in L if 90 <= l['r'].y0 < 780]
    heads0 = [l for l in body if l['bold'] and not re.search(r'CAUTION|NOTE|IMPORTANT|WARNING|DANGER|^---', l['t']) and l['size'] < 13 and
              (l['size'] >= 11.5 or (len(l['t']) < 60 and any(abs(n.y0 - l['r'].y0) < 8 and -1 <= l['r'].x0 - n.x1 < 15 for n in boxes)))]
    heads = []
    for l in sorted(heads0, key=lambda l: (round(l['r'].x0 / 150), l['r'].y0)):
        pr = heads[-1] if heads else None
        if pr and abs(pr['r'].x0 - l['r'].x0) < 4 and -5 <= l['r'].y0 - pr['r'].y1 < 4 and not re.search(r'Fault Codes?\b', l['t']):
            heads[-1] = dict(pr, r=pr['r'] | l['r'], t=(pr['t'] + ' ' + l['t']).replace(' ,', ','))
        else:
            heads.append(dict(l))
    heads.sort(key=lambda l: l['r'].y0)
    codes = [l for l in body if FIG.match(l['t']) and l['size'] <= 9]
    if not codes:
        if heads:
            last_heading = heads[-1]['t']
        continue
    graphics = [pymupdf.Rect(b[:4]) for b in [x['bbox'] for x in page.get_text('dict')['blocks'] if x['type'] == 1]]
    for d in page.get_drawings():
        r = d['rect']
        if r.y1 < 95 or r.y0 > 780 or (r.width > 520 and r.height > 650):
            continue
        if r.width < 0.5 and r.height < 0.5:
            continue
        graphics.append(pymupdf.Rect(r))
    small = [l for l in body if l['size'] < 9.8 and not FIG.match(l['t'])]
    bodytxt = [l for l in body if l['size'] >= 9.8 and l['size'] < 15]
    page_text = ' '.join(l['t'] for l in bodytxt if not (l['size'] >= 11.5 and l['bold']))
    for c in codes:
        cr = c['r']
        span = (296, 560) if cr.x1 > 450 else (40, 292)

        def top_bound(span):
            tb = 90.0
            for o in codes:
                if o is not c and o['r'].y1 <= cr.y0 + 1 and hov(o['r'], *span) > 5:
                    tb = max(tb, o['r'].y1)
            for l in bodytxt:
                if l['r'].y1 <= cr.y0 and hov(l['r'], *span) > 0.5 * l['r'].width:
                    tb = max(tb, l['r'].y1)
            return tb

        top = top_bound(span)
        g_in = [g for g in graphics if g.y1 <= cr.y1 + 2 and g.y0 >= top - 2 and hov(g, *span) > 0]
        twin = any(o is not c and abs(o['r'].y0 - cr.y0) < 40 and hov(o['r'], cr.x0 - 5, cr.x1 + 5) <= 0 for o in codes)
        if span[0] > 290 and not twin and any(g.x0 < 285 for g in g_in):
            span = (40, 560); top = top_bound(span)
            g_in = [g for g in graphics if g.y1 <= cr.y1 + 2 and g.y0 >= top - 2 and hov(g, *span) > 0]
        if not g_in:
            continue
        t_in = [l for l in small if l['r'].y1 <= cr.y1 + 1 and l['r'].y0 >= top - 2 and hov(l['r'], *span) > 0]
        rect = pymupdf.Rect(cr)
        for g in g_in:
            rect |= (g & pymupdf.Rect(span[0] - 15, top - 2, span[1] + 5, cr.y1 + 2))
        for l in t_in:
            rect |= l['r']
        rect = pymupdf.Rect(rect.x0 - 3, rect.y0 - 3, rect.x1 + 3, rect.y1 + 3) & page.rect
        if rect.width < 40 or rect.height < 30:
            continue
        # legend zone below code
        nxt = 780.0
        for o in codes:
            if o is not c and o['r'].y0 >= cr.y1 - 1 and hov(o['r'], *span) > 5:
                nxt = min(nxt, o['r'].y0)
        for l in bodytxt:
            if l['r'].y0 >= cr.y1 and hov(l['r'], *span) > 0.5 * l['r'].width:
                nxt = min(nxt, l['r'].y0)
        for g in graphics:
            if g.y0 > cr.y1 + 4 and hov(g, *span) > 10 and g.height > 15:
                nxt = min(nxt, g.y0)
        leg_lines = [l for l in small if cr.y1 - 1 <= l['r'].y0 < nxt and hov(l['r'], span[0] - 5, span[1] + 5) > 0]
        legend = legend_from(leg_lines)
        labels = []
        for l in t_in:
            if re.fullmatch(r'[\d\s,()-]+|[a-z]', l['t']):
                continue
            if l['t'] not in labels:
                labels.append(l['t'])
        # heading
        hs = [h for h in heads if h['r'].y1 <= cr.y0]
        hs_same = [h for h in hs if hov(h['r'], *span) > 0]
        heading = (hs_same[-1] if hs_same else (hs[-1] if hs else None))
        heading = heading['t'] if heading else last_heading
        subs = [l for l in bodytxt if l['bold'] and l['size'] < 11.5 and l['t'].endswith(':') and l['r'].y1 <= cr.y0 and len(l['t']) < 40]
        sub = subs[-1]['t'].rstrip(':') if subs else ''
        title = heading or grp_name or sec
        if sub and sub.lower() not in ('note', 'caution', 'important') and 'Test' in sec + grp:
            title += f' — {sub}'
        if grp_name and grp_name.lower() != (heading or '').lower():
            title += f' ({grp_name})'
        crumbs = ' › '.join(x for x in [sec, grp, heading] if x)
        parts = []
        if legend:
            parts.append('Legenda: ' + '; '.join(legend) + '.')
        if labels:
            parts.append('Label: ' + ', '.join(labels[:25]) + '.')
        parts.append(f'{crumbs}, halaman {lbl}.')
        if page_text:
            parts.append('Teks halaman: ' + page_text)
        caption = ' '.join(parts)[:1050]
        blob = ' '.join([sec, grp, heading or '', sub, ' '.join(legend)]).lower()
        kws = []
        for rx, words in KW_RULES:
            if re.search(rx, blob):
                kws += [w for w in words if w not in kws]
        for it in legend[:6]:
            n = re.sub(r'^\S+-\s*', '', it).lower()
            if 2 < len(n) < 40 and n not in kws:
                kws.append(n)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM), clip=rect, alpha=False)
        img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        if img.width > 1400:
            img = img.resize((1400, round(img.height * 1400 / img.width)), Image.LANCZOS)
        buf = io.BytesIO(); img.save(buf, 'WEBP', quality=80, method=6)
        data = buf.getvalue()
        h = hashlib.sha256(data).hexdigest()
        figs.append(dict(model=MODEL, kategori=KAT, doc_name=DOC, page_num=pno + 1, fig_code=c['t'], kind='component',
                         title=title, caption=caption, legend='; '.join(legend) or None, keywords=kws, part_numbers=[],
                         width=img.width, height=img.height, bytes=len(data), source_rect=[round(v, 1) for v in rect],
                         source_hash=h, page_label=lbl, _file=f'p{pno + 1:04d}_{h[:8]}.webp'))
        title_count[title] += 1
        open(os.path.join(OUT, figs[-1]['_file']), 'wb').write(data)
    if heads:
        last_heading = heads[-1]['t']

# dedupe titles
for f in figs:
    if title_count[f['title']] > 1:
        f['title'] = f"{f['title']} · {f['fig_code']}"
for f in figs:
    f['storage_path'] = f"zx65usb-5a/{SLUG}/p{f['page_num']:04d}_{slugify(f['title'])}_{f['source_hash'][:8]}.webp"
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
print('figures', len(figs), 'pages', len({f['page_num'] for f in figs}), 'MB', round(sum(f['bytes'] for f in figs) / 1e6, 1))
