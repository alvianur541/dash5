"""Circuit Diagram TAFA-EN-01 (ZX65USB-5A, 12 sheets, outlined text) -> full sheets + tiles, OCR words in caption."""
import json, hashlib, io, os, re, subprocess, tempfile, collections
import pymupdf
from PIL import Image

PDF, OUT = 'src/circuit.pdf', 'out/cir'
os.makedirs(OUT, exist_ok=True)
MODEL = 'ZX65USB-5A'
DOC = 'Circuit Diagram ZX65USB-5A (TAFA-EN-01)'
SLUG = 'circuit-diagram-tafa-en-01'
Image.MAX_IMAGE_PIXELS = None
H = ['harness', 'kabel', 'wiring', 'wire list', 'konektor']
SHEETS = {
    1: ('Electrical Circuit Diagram (Standard)', 4, 3, 3.0, ['wiring diagram', 'skema listrik', 'kelistrikan', 'electrical circuit', 'fuse', 'relay', 'controller']),
    2: ('Electrical Circuit Diagram (Auto Shut-Down, Optional)', 2, 2, 2.6, ['auto shut-down', 'skema listrik', 'relay', 'kelistrikan']),
    3: ('Floor Harness', 3, 2, 3.0, ['floor harness', 'harness lantai'] + H),
    4: ('Main Harness', 3, 2, 3.0, ['main harness', 'harness utama'] + H),
    5: ('Light Harness', 1, 1, 2.2, ['lampu', 'light harness'] + H),
    6: ('Air Conditioner Floor Harness (Optional)', 2, 2, 2.6, ['ac', 'air conditioner', 'harness ac'] + H),
    7: ('Auto Shut-Down Harness (Optional)', 1, 1, 2.2, ['auto shut-down'] + H),
    8: ('Overload Alarm Harness 1 (Optional)', 1, 1, 2.2, ['overload alarm', 'alarm beban'] + H),
    9: ('Travel Alarm Harness (Optional)', 1, 1, 2.2, ['travel alarm', 'alarm jalan'] + H),
    10: ('Electric Lever Harness (Optional)', 1, 1, 2.2, ['electric lever', 'tuas elektrik'] + H),
    11: ('Beacon Light Harness (Cab, Optional)', 1, 1, 2.2, ['beacon', 'rotary lamp', 'lampu rotari'] + H),
    12: ('Hydraulic Circuit Diagram', 3, 2, 2.6, ['skema hidrolik', 'hydraulic circuit', 'diagram hidrolik', 'sirkuit hidrolik', 'pompa', 'control valve', 'pilot']),
}
STOP = {'CAUTION', 'PARTS', 'NUMBERS', 'DRAWING', 'PROVIDED', 'ONLY', 'REFERENCE', 'PURPOSE', 'ORDER', 'CONSULT', 'CATALOG', 'APPLICABLE',
        'MACHINE', 'MODEL', 'ATTACH', 'THE', 'AND', 'FOR', 'ARE', 'SURE', 'BE', 'TO', 'ON', 'OF', 'IN'}


def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')


def ocr(img):
    with tempfile.NamedTemporaryFile(suffix='.png') as f:
        g = img.convert('L')
        if max(g.size) > 6000:
            g.thumbnail((6000, 6000))
        g.save(f.name)
        r = subprocess.run(['tesseract', f.name, '-', '--psm', '11'], capture_output=True, text=True)
    words = collections.OrderedDict()
    for w in re.findall(r'[A-Za-z][A-Za-z0-9_./#()-]{2,}', r.stdout):
        w = w.strip('.,()')
        if len(w) >= 3 and w.upper() not in STOP and sum(c.isalpha() for c in w) >= 2:
            words[w] = 1
    return list(words)


def webp(img):
    q = 82
    while True:
        b = io.BytesIO(); img.save(b, 'WEBP', quality=q, method=6)
        if b.tell() <= 1_000_000 or q <= 40:
            return b.getvalue()
        q -= 8
        if q <= 56 and max(img.size) > 3000:
            img = img.resize((img.width * 3 // 4, img.height * 3 // 4)); q = 70


doc = pymupdf.open(PDF)
figs = []
for pg, (title, cols, rows, zoom, kws) in SHEETS.items():
    page = doc[pg - 1]
    r = page.rect
    body = pymupdf.Rect(r.x0 + 8, r.y0 + 8, r.x1 - 8, r.y1 - 8)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=body, alpha=False)
    big = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    allw = ocr(big)
    full = big.copy(); full.thumbnail((3800, 3800))
    data = webp(full); h = hashlib.sha256(data).hexdigest()
    fn = f'p{pg:02d}_full_{h[:8]}.webp'; open(os.path.join(OUT, fn), 'wb').write(data)
    cap = (f'Lembar penuh {title} — {DOC}, lembar {pg} dari 12 (berlaku ZX65USB-5A). '
           f'Label terbaca (OCR): {", ".join(allw[:300])}')
    figs.append(dict(model=MODEL, kategori='Circuit Diagram', doc_name=DOC, page_num=pg, fig_code=f'sheet-{pg}', kind='sheet',
                     title=f'{title} — lembar penuh'[:200], caption=cap[:4000], legend=None, keywords=(kws + ['circuit diagram', 'skema'])[:60],
                     part_numbers=[], width=full.width, height=full.height, bytes=len(data), source_rect=[round(v, 1) for v in body],
                     source_hash=h, _file=fn, storage_path=f'zx65usb-5a/{SLUG}/p{pg:02d}_{slugify(title)}_full_{h[:8]}.webp'))
    if cols * rows == 1:
        continue
    tw, th = body.width / cols, body.height / rows
    for ry in range(rows):
        for cx in range(cols):
            tile = pymupdf.Rect(body.x0 + cx * tw - 12, body.y0 + ry * th - 12, body.x0 + (cx + 1) * tw + 12, body.y0 + (ry + 1) * th + 12) & body
            px = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=tile, alpha=False)
            im = Image.frombytes('RGB', (px.width, px.height), px.samples)
            if im.convert('L').getextrema()[0] > 200 or sum(1 for v in im.convert('L').resize((60, 60)).getdata() if v < 200) < 15:
                continue
            ws = ocr(im)
            data = webp(im); h = hashlib.sha256(data).hexdigest()
            pos = f'baris {ry + 1}/{rows}, kolom {cx + 1}/{cols}'
            fn = f'p{pg:02d}_r{ry + 1}c{cx + 1}_{h[:8]}.webp'; open(os.path.join(OUT, fn), 'wb').write(data)
            t2 = f'{title} — potongan {pos}' + (f': {", ".join(ws[:4])}' if ws else '')
            figs.append(dict(model=MODEL, kategori='Circuit Diagram', doc_name=DOC, page_num=pg, fig_code=f'sheet-{pg}-r{ry + 1}c{cx + 1}', kind='tile',
                             title=t2[:200], caption=(f'Potongan {pos} dari {title} ({DOC}, lembar {pg}). Label terbaca (OCR): {", ".join(ws)}')[:4000],
                             legend=None, keywords=(kws + ['circuit diagram', 'skema'])[:60], part_numbers=[], width=im.width, height=im.height,
                             bytes=len(data), source_rect=[round(v, 1) for v in tile], source_hash=h, _file=fn,
                             storage_path=f'zx65usb-5a/{SLUG}/p{pg:02d}_{slugify(title, 40)}_r{ry + 1}c{cx + 1}_{h[:8]}.webp'))
    print(pg, title, 'words', len(allw), flush=True)
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
print('figs', len(figs), 'MB', round(sum(f['bytes'] for f in figs) / 1e6, 1), 'max', max(f['bytes'] for f in figs))
