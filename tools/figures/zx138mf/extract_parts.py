"""Parts Catalog ZX130-5G/ZX138MF-5G (PDAGF0-1-3 / PDAGF0-E1-3) -> exploded-view figures for ZX138MF-5G.

Usage: python3 -I extract_parts.py <pdf> <doc_code> <doc_name> <slug> <out>
Groups pages by footer CODE; illustration region = y 95 .. (list header or footer); list rows parsed by column x.
Groups whose Applicable Model is only 130 / 130_WW are skipped.
"""
import sys, re, json, io, os, hashlib, collections
import pymupdf
from PIL import Image

PDF, DOCCODE, DOC, SLUG, OUT = sys.argv[1:6]
os.makedirs(OUT, exist_ok=True)
JP = re.compile(r'[　-ヿ一-鿿＀-￯]')
ITEM = re.compile(r'^(\d{2,3}[A-Z]?\d?|\d{2}-\d{2,3})$')
PN = re.compile(r'^(?:[A-Z]{0,3}\d{5,10}[A-Z]{0,4}|[A-Z]\d{6}|\+{5,})$')

KW = [(r'PUMP', ['pompa hidrolik', 'main pump', 'pompa']), (r'REGULATOR', ['regulator pompa']), (r'SWING', ['swing', 'motor swing']),
      (r'TRAVEL', ['travel', 'motor travel']), (r'VALVE;CONTROL|CONTROL VALVE', ['control valve', 'katup kontrol']),
      (r'PILOT', ['pilot valve', 'joystick', 'tuas']), (r'CYLINDER|CYL', ['silinder', 'cylinder']),
      (r'FILTER|ELEMENT', ['filter', 'saringan']), (r'BUCKET', ['bucket']), (r'BOOM', ['boom']), (r'\bARM\b', ['arm']),
      (r'TRACK|ROLLER|IDLER|SPROCKET|SHOE', ['undercarriage', 'kaki']), (r'CAB|SEAT', ['kabin', 'cab']),
      (r'HARNESS|WIRE|BATTERY|SWITCH|LAMP|LIGHT|MONITOR|CONTROLLER|SENSOR|RELAY', ['kelistrikan', 'listrik']),
      (r'ENGINE|RADIATOR|COOLER|FAN|MUFFLER', ['engine', 'mesin', 'pendingin']), (r'HOSE|PIPE|TUBE', ['selang', 'pipa', 'hose']),
      (r'GUARD|COVER', ['cover', 'pelindung', 'guard']), (r'CENTER JOINT|JOINT;CENTER', ['center joint', 'swivel joint']),
      (r'AIR CONDITIONER|A/C', ['ac', 'air conditioner']), (r'GREASE|LUBRICAT', ['grease', 'pelumasan']), (r'GRAPPLE', ['grapple'])]


def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')


def page_info(p):
    ws = p.get_text('words')
    txt = p.get_text()
    code = (re.search(r'CODE:(\S+)', txt) or [None, None])[1]
    bottom = ' '.join(w[4] for w in sorted([w for w in ws if w[1] > 740], key=lambda w: (round(w[1]), w[0])))
    m = re.search(r'\b(\d{3}[A-Z]?)\b', bottom.replace(DOCCODE, ''))
    pcode = m.group(1) if m else None
    title = ' '.join(w[4] for w in sorted([w for w in ws if w[1] < 40], key=lambda w: w[0]))
    app = (re.search(r'Applicable Model \(適用機種\):\s*([^\n]*)', txt) or [None, '-'])[1].strip()
    ser = (re.search(r'Serial No\.\(適用号機\):\s*([^\n]*)', txt) or [None, ''])[1].strip()
    hdr = [w for w in ws if w[4] == 'ITEM' and w[0] < 40]
    return ws, code, pcode, title, app, ser, (hdr[0][1] if hdr else None)


def parse_rows(ws, y0):
    rows = collections.defaultdict(list)
    for w in ws:
        if w[1] > y0 + 25 and w[1] < 740:
            rows[round(w[1] / 4)].append(w)
    items = []
    for k in sorted(rows):
        r = sorted(rows[k], key=lambda w: w[0])
        it = next((w[4] for w in r if w[0] < 45 and ITEM.match(w[4])), None)
        pn = next((w[4] for w in r if 45 <= w[0] < 110 and PN.match(w[4])), None)
        name = ' '.join(w[4] for w in r if 110 <= w[0] < 330 and not JP.search(w[4]) and not w[4].startswith('DC') and w[4] not in ('*', '**', '***', '****'))
        name = re.sub(r'^\*+\s*', '', name).strip()
        qty = next((w[4] for w in r if 330 <= w[0] < 355 and re.fullmatch(r'\d+|AR', w[4])), None)
        sc = ''.join(w[4] for w in r if 355 <= w[0] < 385 and re.fullmatch(r'[A-Z]{1,2}', w[4]))
        repl = next((w[4] for w in r if 465 <= w[0] < 530 and PN.match(w[4]) and '+' not in w[4]), None)
        if it or pn:
            items.append(dict(item=it or '-', pn=None if (pn or '').startswith('+') else pn, name=name, qty=qty, sc=sc, repl=repl))
        elif items and name and name.startswith('('):
            items[-1]['name'] += ' ' + name
    return items


def fmt(i):
    s = f"{i['item']} {i['name']}".strip()
    if i['pn']:
        s += f" ({i['pn']})"
    if i['qty'] and i['qty'] != '1':
        s += f" ×{i['qty']}"
    tags = []
    if 'K' in i['sc']:
        tags.append('kit')
    if 'D' in i['sc']:
        tags.append('dealer')
    if i['repl']:
        tags.append(f"ganti {i['repl']}")
    return s + (f" [{', '.join(tags)}]" if tags else '')


doc = pymupdf.open(PDF)
groups = collections.OrderedDict()
for i, p in enumerate(doc):
    ws, code, pcode, title, app, ser, hdr_y = page_info(p)
    if not code or not title or title in ('CONTENTS', 'MEMORANDUM'):
        continue
    g = groups.setdefault(code, dict(title=title, app=app, ser=ser, ill=[], items=[]))
    if hdr_y is not None:
        g['items'] += parse_rows(ws, hdr_y)
    bottom = hdr_y - 17 if hdr_y is not None else 748.5
    if bottom - 100 < 120:
        continue
    clip = pymupdf.Rect(10, 101, p.rect.width - 10, bottom)
    has_draw = len(p.get_drawings()) > 5 or any(pymupdf.Rect(b['bbox']).intersects(clip) for b in p.get_text('dict')['blocks'] if b['type'] == 1)
    if not has_draw:
        continue
    # tighten to drawn content
    rects = [pymupdf.Rect(d['rect']) for d in p.get_drawings() if pymupdf.Rect(d['rect']).intersects(clip) and d['rect'].width < 560]
    rects += [pymupdf.Rect(b['bbox']) for b in p.get_text('dict')['blocks'] if pymupdf.Rect(b['bbox']).intersects(clip) and b['bbox'][1] > 100]
    if rects:
        u = rects[0]
        for r in rects[1:]:
            u |= r
        clip = (u & clip)
        clip = pymupdf.Rect(clip.x0 - 6, max(101, clip.y0 - 6), clip.x1 + 6, min(bottom, clip.y1 + 6))
    if clip.height < 80:
        continue
    g['ill'].append((i + 1, pcode, clip))

figs = []
skipped = 0
for code, g in groups.items():
    if not g['ill']:
        continue
    if g['app'] not in ('-', '') and '138' not in g['app']:
        skipped += 1
        continue
    items = g['items']
    assy = next((i['pn'] for i in items if i['pn']), None)
    legend = '; '.join(fmt(i) for i in items)
    pns = []
    for i in items:
        for v in (i['pn'], i['repl']):
            if v and v not in pns:
                pns.append(v)
    blob = g['title'] + ' ' + ' '.join(i['name'] for i in items[:6])
    kws = ['gambar urai', 'exploded view', 'parts catalog', 'katalog part', 'sparepart', 'part number']
    for rx, w in KW:
        if re.search(rx, blob, re.I):
            kws += [x for x in w if x not in kws]
    if any('KIT;SEAL' in i['name'] or 'SEAL KIT' in i['name'] for i in items):
        kws += ['seal kit', 'kit seal']
    n = len(g['ill'])
    for k, (pg, pcode, clip) in enumerate(g['ill'], 1):
        page = doc[pg - 1]
        zoom = min(3.2, 1500 / clip.width)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
        img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        buf = io.BytesIO(); img.save(buf, 'WEBP', quality=80, method=6)
        q = 80
        while buf.tell() > 1_000_000 and q > 40:
            q -= 10; buf = io.BytesIO(); img.save(buf, 'WEBP', quality=q, method=6)
        data = buf.getvalue(); h = hashlib.sha256(data).hexdigest()
        title = f"{g['title']} — gambar urai" + (f' {k}/{n}' if n > 1 else '') + f' (hal. {pcode})'
        app = '' if g['app'] in ('-', '') else f", model berlaku {g['app']}"
        cap = (f"Gambar urai Parts Catalog {DOCCODE} hal. {pcode}, grup {g['title']}" + (f' (assy {assy})' if assy else '')
               + f", serial {g['ser']}{app}. Daftar part: {legend}")
        fn = f'p{pg:04d}_{h[:8]}.webp'
        open(os.path.join(OUT, fn), 'wb').write(data)
        figs.append(dict(model='ZX138MF-5G', kategori='PARTS CATALOG', doc_name=DOC, page_num=pg, fig_code=pcode, kind='exploded',
                         title=title[:200], caption=cap[:4000], legend=legend[:2000] or None, keywords=kws[:60], part_numbers=pns[:200],
                         width=img.width, height=img.height, bytes=len(data), source_rect=[round(v, 1) for v in clip], source_hash=h,
                         _file=fn, storage_path=f"zx138mf-5g/{SLUG}/p{pg:04d}_{slugify(title)}_{h[:8]}.webp"))
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
print('groups', len(groups), 'figs', len(figs), 'skipped(130 only)', skipped, 'MB', round(sum(f['bytes'] for f in figs) / 1e6, 1),
      'no-legend', sum(1 for f in figs if not f['legend']), 'max bytes', max(f['bytes'] for f in figs))
