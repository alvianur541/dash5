"""Circuit Diagram TTDAGF0-EN-01 (13 sheets) -> full sheets + readable tiles with component labels."""
import json, hashlib, io, os, re, unicodedata, collections
import pymupdf
from PIL import Image

PDF, OUT = 'src/cir.pdf', 'out/cir'
os.makedirs(OUT, exist_ok=True)
DOC = 'Circuit Diagram ZX110MF-5G/130-5G/138MF-5G (TTDAGF0-EN-01)'
SLUG = 'circuit-diagram-ttdagf0-en-01'
Image.MAX_IMAGE_PIXELS = None

SHEETS = {  # page: (title, grid cols, rows, zoom, base keywords)
    1: ('Electrical Circuit Diagram', 4, 4, 3.0, ['wiring diagram', 'skema listrik', 'kelistrikan', 'electrical circuit', 'fuse', 'relay', 'controller']),
    2: ('Connectors (Connector Chart)', 2, 3, 1.7, ['konektor', 'connector', 'pin', 'soket']),
    3: ('Cab Harness', 4, 4, 3.0, ['harness kabin', 'cab harness', 'kabel', 'wiring', 'wire list']),
    4: ('Engine Harness', 4, 4, 3.0, ['harness engine', 'engine harness', 'kabel', 'wiring', 'wire list']),
    5: ('Pump Harness', 2, 2, 3.0, ['harness pompa', 'pump harness', 'kabel', 'wiring']),
    6: ('Monitor Harness', 2, 2, 3.0, ['harness monitor', 'monitor harness', 'kabel', 'wiring']),
    7: ('Key Switch Harness', 1, 1, 2.0, ['kunci kontak', 'key switch', 'harness', 'wiring']),
    8: ('GSM (Mobile Communication Terminal) Harness', 1, 1, 2.0, ['gsm', 'komunikasi', 'harness', 'e-service']),
    9: ('Satellite Communication Harness', 1, 1, 2.0, ['satelit', 'komunikasi', 'harness', 'e-service']),
    10: ('Pilot Shut-Off Solenoid Valve Harness', 1, 1, 2.0, ['pilot shut-off', 'gate lock', 'solenoid', 'harness']),
    11: ('Air Conditioner Harness', 2, 2, 2.4, ['ac', 'air conditioner', 'harness ac', 'wiring ac']),
    12: ('Hydraulic Circuit Diagram (ZX130-5G)', 1, 1, 1.0, ['skema hidrolik', 'hydraulic circuit', 'zx130-5g']),
    13: ('Hydraulic Circuit Diagram (ZX110MF-5G, ZX138MF-5G)', 3, 2, 2.5, ['skema hidrolik', 'hydraulic circuit', 'diagram hidrolik', 'sirkuit hidrolik', 'pompa', 'control valve', 'pilot']),
}
POS = {(1, 1): ['tengah'], }
STOP = {'ZX110MF-5G', 'MODEL', 'APPLICABLE', 'MACHINE', 'CAUTION', 'PARTS', 'NUMBERS', 'DRAWING', 'PROVIDED', 'ONLY', 'REFERENCE',
        'PURPOSE', 'ORDER', 'CONSULT', 'CATALOG', 'ATTACH', 'COLOR', 'FROM', 'SIZE', 'COMMENT', 'CIRCUIT', 'WITH', 'TTDAGF0-EN-01'}


def norm(t):
    return unicodedata.normalize('NFKC', t).strip()


def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')


def spans(page):
    out = []
    for b in page.get_text('dict')['blocks']:
        if b['type']:
            continue
        for l in b['lines']:
            for s in l['spans']:
                t = norm(s['text'])
                if t:
                    out.append((pymupdf.Rect(s['bbox']), t))
    return out


def labels_in(sp, rect):
    names, pns = collections.Counter(), []
    for r, t in sp:
        if not rect.intersects(r):
            continue
        for pn in re.findall(r'#\s?([0-9A-Z]{7,10})\b', t):
            if pn not in pns:
                pns.append(pn)
        t2 = t.replace('_', ' ').strip('#').strip()
        if re.fullmatch(r'[A-Z][A-Z0-9 ./()&+-]{3,40}', t2) and sum(c.isalpha() for c in t2) >= 4 and t2 not in STOP \
                and not re.fullmatch(r'[A-Z]{1,3}\d*(-\d+)?', t2) and not re.fullmatch(r'(AVS?S?|AEX|AESSX|CAVS|AV)\b.*', t2):
            names[t2] += 1
    ordered = [n for n, _ in names.most_common()]
    ordered.sort(key=lambda n: (-(' ' in n or len(n) > 6), -names[n]))
    return ordered, pns


FIX = {'PIROT': 'PILOT', 'IMFORMATION': 'INFORMATION'}


def fix(t):
    for a, b in FIX.items():
        t = t.replace(a, b).replace(a.lower(), b.lower())
    return t


def save(img, title, cap, kws, pns, pg, kind, rect):
    title = fix(title); kws = [fix(k) for k in kws]
    buf = io.BytesIO(); img.save(buf, 'WEBP', quality=80, method=6)
    data = buf.getvalue(); h = hashlib.sha256(data).hexdigest()
    fn = f'p{pg:04d}_{h[:8]}.webp'
    open(os.path.join(OUT, fn), 'wb').write(data)
    figs.append(dict(model='ZX138MF-5G', kategori='Circuit Diagram', doc_name=DOC, page_num=pg, fig_code=None, kind=kind,
                     title=title, caption=cap[:1500], legend=None, keywords=list(dict.fromkeys(kws))[:45], part_numbers=pns[:40],
                     width=img.width, height=img.height, bytes=len(data), source_rect=[round(v, 1) for v in rect], source_hash=h,
                     _file=fn, storage_path=f'zx138mf-5g/{SLUG}/p{pg:04d}_{slugify(title)}_{h[:8]}.webp'))


def posname(c, r, nc, nr):
    v = ['atas', 'tengah', 'bawah'] if nr == 3 else (['atas', 'bawah'] if nr == 2 else ['atas', 'tengah atas', 'tengah bawah', 'bawah'])
    h = ['kiri', 'kanan'] if nc == 2 else (['kiri', 'tengah', 'kanan'] if nc == 3 else ['kiri', 'kiri-tengah', 'kanan-tengah', 'kanan'])
    return f'{v[r]} {h[c]}'


doc = pymupdf.open(PDF)
figs = []
for pg, (title, nc, nr, zoom, bkw) in SHEETS.items():
    page = doc[pg - 1]; sp = spans(page)
    names, pns = labels_in(sp, page.rect)
    z = min(2400 / page.rect.width, 2400 / page.rect.height)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=False)
    img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    cap = (f'Lembar penuh {title} — Circuit Diagram TTDAGF0-EN-01 (berlaku ZX110MF-5G/130-5G/138MF-5G), lembar {pg} dari 13. '
           f'Komponen/label: {", ".join(names[:60])}.')
    save(img, f'{title} (lembar penuh)', cap, bkw + ['circuit diagram', 'diagram', 'lembar penuh'] + [n.lower() for n in names[:15]], pns, pg, 'sheet', page.rect)
    if nc * nr == 1:
        continue
    W, H = page.rect.width / nc, page.rect.height / nr
    ov = 0.06
    for r in range(nr):
        for c in range(nc):
            rect = pymupdf.Rect(max(0, (c - ov) * W), max(0, (r - ov) * H), min(page.rect.width, (c + 1 + ov) * W), min(page.rect.height, (r + 1 + ov) * H))
            tnames, tpns = labels_in(sp, rect)
            if len(tnames) < 2 and not tpns:
                continue
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=rect, alpha=False)
            img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
            if img.width > 2000:
                img = img.resize((2000, round(img.height * 2000 / img.width)), Image.LANCZOS)
            where = posname(c, r, nc, nr)
            ttl = f'{title} — bagian {where}: ' + ', '.join(tnames[:4])
            cap = (f'{title} bagian {where} (Circuit Diagram TTDAGF0-EN-01, lembar {pg}). Komponen/label di bagian ini: '
                   f'{", ".join(tnames[:50])}.' + (f' Part number komponen: {", ".join(tpns[:30])}.' if tpns else ''))
            save(img, ttl, cap, bkw + ['circuit diagram', 'potongan diagram'] + [n.lower() for n in tnames[:25]], tpns, pg, 'tile', rect)
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
print(len(figs), collections.Counter(f['kind'] for f in figs), round(sum(f['bytes'] for f in figs) / 1e6, 1), 'MB')
for f in figs[:3] + figs[20:23]:
    print(f['title'][:150], '|', f['part_numbers'][:5], f['width'], f['height'], f['bytes'])
