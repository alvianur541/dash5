"""Old-format Hitachi Parts Catalog (PAFA-E1-1 / PAFA-EG1-1, ZX65USB-5A) -> exploded-view figures + text chunks.
Usage: python3 -I extract_parts_old.py <pdf> <doc_code> <doc_name> <slug> <kategori_text> <sistem> <out>
"""
import sys, re, json, io, os, hashlib, collections
import pymupdf
from PIL import Image

PDF, DOCCODE, DOC, SLUG, KAT, SISTEM, OUT = sys.argv[1:8]
MODEL = 'ZX65USB-5A'
os.makedirs(OUT, exist_ok=True)
JP = re.compile(r'[　-ヿ一-鿿＀-￯]')
ITEM = re.compile(r'^(\d{1,3}[A-Z]?|\d{2}-\d{2,3})$')
PN = re.compile(r'^(?:YNM\d{6}-\d{5}[A-Z]?|[A-Z]{0,3}\d{5,10}[A-Z]{0,4}|[A-Z]\d{6}|\+{5,})$')
PCODE = re.compile(r'^\d{3}[A-Z]?$')

KW = [(r'PUMP', ['pompa hidrolik', 'main pump', 'pompa']), (r'REGULATOR', ['regulator pompa']), (r'SWING', ['swing', 'motor swing']),
      (r'TRAVEL', ['travel', 'motor travel']), (r'VALVE;CONTROL|CONTROL VALVE', ['control valve', 'katup kontrol']),
      (r'PILOT', ['pilot valve', 'joystick', 'tuas']), (r'CYLINDER|CYL', ['silinder', 'cylinder']),
      (r'FILTER|ELEMENT', ['filter', 'saringan']), (r'BLADE', ['blade']), (r'BOOM', ['boom']), (r'\bARM\b', ['arm']),
      (r'HOSE|PIPE|TUBE', ['selang', 'pipa', 'hose']), (r'JOINT', ['center joint', 'swivel joint']),
      (r'PISTON|RING|LINER|CRANK|CAM|VALVE|HEAD|GASKET', ['overhaul engine', 'engine']),
      (r'INJECT|FUEL', ['injektor', 'pompa injeksi', 'bahan bakar', 'solar']), (r'WATER PUMP|THERMOSTAT|RADIATOR|FAN', ['pendingin', 'water pump']),
      (r'STARTER|ALTERNATOR|GENERATOR|DYNAMO', ['starter', 'alternator', 'kelistrikan engine']),
      (r'OIL PUMP|OIL FILTER|LUB', ['pompa oli', 'filter oli', 'pelumasan']), (r'TURBO|MANIFOLD|MUFFLER|AIR', ['intake', 'exhaust'])]


def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')


def page_info(p):
    ws = p.get_text('words')
    txt = p.get_text()
    title = ' '.join(w[4] for w in sorted([w for w in ws if w[1] < 52 and not JP.search(w[4])], key=lambda w: w[0]))
    app = (re.search(r'Applicable Model \(適用機種\):\s*([^\n]*)', txt) or [None, '-'])[1].strip()
    ser = (re.search(r'Serial No\.\(適用号機\):\s*([^\n]*)', txt) or [None, ''])[1].strip()
    pc = [w[4] for w in ws if w[1] > 770 and PCODE.match(w[4])]
    hdr = [w for w in ws if w[4] == 'ITEM' and w[0] < 45]
    return ws, title, app, ser, (pc[0] if pc else None), (hdr[0][1] if hdr else None)


def parse_rows(ws, y0):
    rows = collections.defaultdict(list)
    for w in ws:
        if y0 + 30 < w[1] < 770:
            rows[round(w[1] / 4)].append(w)
    items = []
    for k in sorted(rows):
        r = sorted(rows[k], key=lambda w: w[0])
        it = next((w[4] for w in r if w[0] < 52 and ITEM.match(w[4])), None)
        pn = next((w[4] for w in r if 52 <= w[0] < 125 and PN.match(w[4])), None)
        name = ' '.join(w[4] for w in r if 120 <= w[0] < 335 and not JP.search(w[4]) and not re.match(r'^DC[A-Z]?\d', w[4])
                        and w[4] not in ('*', '**', '***', '****'))
        name = re.sub(r'^\*+\s*', '', name).strip()
        qty = next((w[4] for w in r if 335 <= w[0] < 372 and re.fullmatch(r'\d+|AR', w[4])), None)
        sc = ''.join(w[4] for w in r if 372 <= w[0] < 398 and re.fullmatch(r'[A-Z]{1,2}\d?', w[4]))
        sern = ' '.join(w[4] for w in r if 398 <= w[0] < 470 and not JP.search(w[4]))
        repl = next((w[4] for w in r if 470 <= w[0] < 548 and PN.match(w[4]) and '+' not in w[4]), None)
        if it or pn:
            items.append(dict(item=it or '-', pn=None if (pn or '').startswith('+') else pn, name=name, qty=qty, sc=sc, ser=sern, repl=repl))
        elif items and name and (name.startswith('(') or not JP.search(name)) and len(name) < 80:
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
    if i['ser']:
        tags.append(f"S/N {i['ser']}")
    if i['repl']:
        tags.append(f"ganti {i['repl']}")
    return s + (f" [{', '.join(tags)}]" if tags else '')


doc = pymupdf.open(PDF)
groups = collections.OrderedDict()
run, last = 0, None
for i, p in enumerate(doc):
    ws, title, app, ser, pc, hdr_y = page_info(p)
    if not pc or not title or title.upper() in ('CONTENTS', 'MEMORANDUM', 'INDEX') or ('Applicable' not in p.get_text() and not p.get_images()):
        continue
    if title != last:
        run += 1; last = title
    key = (title, run)
    g = groups.setdefault(key, dict(title=title, app=app, ser=ser, ill=[], items=[], pcs=[]))
    if pc not in g['pcs']:
        g['pcs'].append(pc)
    if hdr_y is not None:
        g['items'] += parse_rows(ws, hdr_y)
        continue
    clip = pymupdf.Rect(10, 100, p.rect.width - 10, 768)
    rects = [pymupdf.Rect(d['rect']) for d in p.get_drawings() if pymupdf.Rect(d['rect']).intersects(clip) and d['rect'].width < 500 and d['rect'].height < 600]
    rects += [pymupdf.Rect(b['bbox']) for b in p.get_text('dict')['blocks'] if pymupdf.Rect(b['bbox']).intersects(clip) and b['bbox'][1] > 60 and (b['type'] == 1 or b['bbox'][3] < 755)]
    if len(rects) < 5 and not any(b['type'] == 1 for b in p.get_text('dict')['blocks']):
        continue
    if not rects:
        continue
    u = rects[0]
    for r in rects[1:]:
        u |= r
    clip = u & clip
    clip = pymupdf.Rect(clip.x0 - 6, max(100, clip.y0 - 6), clip.x1 + 6, min(768, clip.y1 + 6))
    if clip.height < 80:
        continue
    g['ill'].append((i + 1, pc, clip))

figs, texts, skipped = [], [], 0
for (title, _), g in groups.items():
    if g['app'] not in ('-', '') and '65' not in g['app']:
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
    pages = g['pcs'][0] + (f" s/d {g['pcs'][-1]}" if len(g['pcs']) > 1 else '')
    if items:
        lines = []
        for i in items:
            row = f"{i['item']:>4} | {i['pn'] or '-':<16} | {i['name']} | qty {i['qty'] or '-'}"
            if i['sc']:
                row += f" | kode {i['sc']}"
            if i['ser']:
                row += f" | S/N {i['ser']}"
            if i['repl']:
                row += f" | pengganti {i['repl']}"
            lines.append(row)
        body = '\n'.join(lines)
        head = (f"Section: {title}\nModel: {MODEL}\nKategori: {KAT}\nDocument: {DOC}\n\n"
                f"Sistem   : {SISTEM}\nGrup     : {title}\nBerlaku  : {MODEL} (serial {g['ser'] or '020001-'})"
                + ('' if g['app'] in ('-', '') else f", model {g['app']}") +
                f"\nHalaman  : {pages}\nKeterangan: kolom = item | part number | nama part | qty per unit (part bertanda * = sub-part assy induk) | "
                f"kode servis (D = hanya dealer, K = bagian kit) | serial berlaku | part pengganti. '-' = part tidak dijual terpisah.\n\n")
        chunk = []
        acc = ''
        for ln in lines:
            if len(acc) + len(ln) > 6000:
                chunk.append(acc); acc = ''
            acc += ln + '\n'
        chunk.append(acc)
        for k, c in enumerate(chunk, 1):
            h = head if len(chunk) == 1 else head.replace(f"Section: {title}", f"Section: {title} (bagian {k}/{len(chunk)})", 1)
            texts.append(dict(model=MODEL, kategori=KAT, content=(h + c).strip()))
    blob = title + ' ' + ' '.join(i['name'] for i in items[:6])
    kws = ['gambar urai', 'exploded view', 'parts catalog', 'katalog part', 'sparepart', 'part number']
    for rx, w in KW:
        if re.search(rx, blob, re.I):
            kws += [x for x in w if x not in kws]
    if any('SEAL' in i['name'] and 'KIT' in i['name'] for i in items):
        kws += ['seal kit', 'kit seal']
    n = len(g['ill'])
    for k, (pg, pc, clip) in enumerate(g['ill'], 1):
        page = doc[pg - 1]
        zoom = min(3.2, 1500 / clip.width)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
        img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        buf = io.BytesIO(); img.save(buf, 'WEBP', quality=80, method=6)
        q = 80
        while buf.tell() > 1_000_000 and q > 40:
            q -= 10; buf = io.BytesIO(); img.save(buf, 'WEBP', quality=q, method=6)
        data = buf.getvalue(); h = hashlib.sha256(data).hexdigest()
        ftitle = f"{title} — gambar urai" + (f' {k}/{n}' if n > 1 else '') + f' (hal. {pc})'
        cap = (f"Gambar urai {DOC} hal. {pc}, grup {title}" + (f' (assy {assy})' if assy else '')
               + f", serial {g['ser']}. Daftar part: {legend}")
        fn = f'p{pg:04d}_{h[:8]}.webp'
        open(os.path.join(OUT, fn), 'wb').write(data)
        figs.append(dict(model=MODEL, kategori='PARTS CATALOG', doc_name=DOC, page_num=pg, fig_code=pc, kind='exploded',
                         title=ftitle[:200], caption=cap[:4000], legend=legend[:2000] or None, keywords=kws[:60], part_numbers=pns[:200],
                         width=img.width, height=img.height, bytes=len(data), source_rect=[round(v, 1) for v in clip], source_hash=h,
                         _file=fn, storage_path=f"zx65usb-5a/{SLUG}/p{pg:04d}_{slugify(ftitle)}_{h[:8]}.webp"))
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
json.dump(texts, open(os.path.join(OUT, 'text.json'), 'w'), ensure_ascii=False, indent=1)
print('groups', len(groups), 'figs', len(figs), 'texts', len(texts), 'skipped', skipped, 'MB', round(sum(f['bytes'] for f in figs) / 1e6, 1),
      'no-legend', sum(1 for f in figs if not f['legend']), 'items', sum(len(g['items']) for g in groups.values()))
