"""Engine Manual Isuzu 4BG1 Tier 2 (EDAG-EN-00) -> figures. Illustrations sit in the left column (x<275),
text in the right column; each graphic cluster is titled from the nearest step heading / sub-step at its height."""
import json, re, io, os, hashlib, unicodedata, collections
import pymupdf
from PIL import Image

PDF, OUT = 'src/eng.pdf', 'out/eng'
os.makedirs(OUT, exist_ok=True)
DOC = 'Engine Manual Isuzu 4BG1 Tier 2 (EDAG-EN-00)'
SLUG = 'engine-manual-edag-en-00'
KW = [(r'disassembl|remov', ['bongkar', 'overhaul', 'cara bongkar']), (r'reassembl|install|assembl', ['rakit', 'pasang', 'cara merakit']),
      (r'inspect|measur|clearance|check|wear|runout|deflection|flatness', ['ukur', 'cek', 'pengukuran', 'clearance', 'batas pakai']),
      (r'adjust', ['setel', 'penyetelan', 'adjustment']), (r'valve', ['klep', 'katup', 'valve']), (r'piston|ring', ['piston', 'ring piston']),
      (r'crankshaft|bearing', ['kruk as', 'crankshaft', 'metal duduk']), (r'camshaft', ['noken as', 'camshaft']), (r'cylinder head', ['cylinder head', 'kepala silinder']),
      (r'cylinder|liner|bore', ['silinder', 'liner', 'boring']), (r'injection|nozzle|injector|fuel', ['injeksi', 'nozzle', 'injector', 'bahan bakar', 'pompa injeksi']),
      (r'timing', ['timing', 'timing gear']), (r'oil pump|lubricat|oil cooler', ['pompa oli', 'pelumasan', 'oli mesin']),
      (r'water pump|thermostat|cooling|radiator', ['pendinginan', 'water pump', 'thermostat', 'overheat']), (r'turbo', ['turbocharger', 'turbo']),
      (r'starter|starting motor', ['starter', 'motor starter']), (r'alternator|generator', ['alternator', 'pengisian']), (r'torque|tighten', ['torsi', 'kekencangan baut']),
      (r'special tool', ['special tool', 'alat khusus']), (r'troubleshoot|hard starting|smoke|knock|noise', ['troubleshooting mesin', 'gejala', 'mesin susah hidup', 'asap'])]


def norm(t):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', t)).strip()


def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')


BADHEAD = re.compile(r'^(\(|\d+$|Note|NOTE|Important|IMPORTANT|PAGE|N·m|Remedy|Caution|CAUTION|Warning|WARNING|mm|Standard|Limit|kgf)\b')
ROMAN = lambda t: re.sub(r'\b(Iii|Ii|Iv)\b', lambda m: m.group(1).upper(), t)
doc = pymupdf.open(PDF)
figs = []
last_head = ''
for pno, page in enumerate(doc):
    W = page.rect.width
    lines = []
    for b in page.get_text('dict')['blocks']:
        if b['type']:
            continue
        for l in b['lines']:
            sp = [s for s in l['spans'] if s['text'].strip()]
            if sp:
                lines.append(dict(r=pymupdf.Rect(l['bbox']), t=norm(' '.join(s['text'] for s in sp)), size=max(s['size'] for s in sp),
                                  bold=any('Bold' in s['font'] for s in sp)))
    hdr = next((l for l in lines if l['r'].y1 < 55 and l['bold']), None)
    section = re.sub(r'\s*\d+\s*[–-]\s*\d+\s*', ' ', hdr['t']).strip() if hdr else ''
    section = re.sub(r'\s+', ' ', section)
    body = [l for l in lines if l['r'].y0 > 55]
    if 'TROUBLESHOOTING' in section.upper():
        continue
    if W > 700:  # spread page: whole page as one figure
        clips = [pymupdf.Rect(20, 55, W - 20, 820)]
    else:
        graphics = [pymupdf.Rect(b['bbox']) for b in page.get_text('dict')['blocks'] if b['type'] == 1]
        graphics = [g for g in graphics if not (g.width < 32 and g.height < 32)]  # skip small icons
        graphics += [pymupdf.Rect(d['rect']) for d in page.get_drawings() if d['rect'].y0 > 55 and d['rect'].x1 < 300 and d['rect'].width < 260 and not (d['rect'].x0 >= 236 and d['rect'].width < 36 and d['rect'].height < 36)
                     and (d['rect'].width > 3 or d['rect'].height > 3)]
        alld = [pymupdf.Rect(b['bbox']) for b in page.get_text('dict')['blocks'] if b['type'] == 1] + [pymupdf.Rect(d['rect']) for d in page.get_drawings() if d['rect'].width > 3 or d['rect'].height > 3]
        allg = [g for g in alld if g.y0 > 55 and g.y1 < 800 and g.x0 >= 30 and g.x1 <= 570 and not (g.x0 >= 236 and g.width < 36 and g.height < 36)]
        txt_in = lambda g: sum(1 for l in body if l['size'] >= 9.6 and g.contains(l['r']))
        wide = [g for g in allg if ((g.x1 > 310 and g.x0 < 240 and (g.width > 120 or g.height > 80)) or (g.x0 > 280 and g.width > 60 and g.height > 50)) and txt_in(g) == 0]
        if wide:
            u = allg[0]
            for g in allg[1:]:
                u = u | g
            for l in body:
                if l['size'] < 9.6 and u.intersects(l['r']):
                    u |= l['r']
            clips_full = [pymupdf.Rect(u.x0 - 4, u.y0 - 4, u.x1 + 4, u.y1 + 4) & page.rect]
        else:
            clips_full = None
        graphics = [g for g in allg if g.x0 < 240 and g.x1 < 300]
        if not graphics:
            if body:
                heads = [l for l in body if l['bold'] and l['r'].x0 > 270]
                if heads: last_head = heads[-1]['t']
            continue
        graphics.sort(key=lambda g: g.y0)
        clusters = []
        for g in graphics:
            if clusters and g.y0 <= clusters[-1].y1 + 14:
                clusters[-1] |= g
            else:
                clusters.append(pymupdf.Rect(g))
        clips = []
        if clips_full:
            clusters = []
            clips = clips_full
        for c in clusters:
            labels = [l['r'] for l in body if l['r'].x1 < 290 and l['size'] < 9.6 and c.intersects(l['r'] + (-6, -6, 6, 6))]
            for r in labels:
                c |= r
            c = pymupdf.Rect(c.x0 - 4, c.y0 - 4, c.x1 + 4, c.y1 + 4) & page.rect
            if c.width >= 70 and c.height >= 45:
                clips.append(c)
    right = [l for l in body if l['r'].x0 > 270 or W > 700 or (clips and clips[0].width > 350)]
    for k, clip in enumerate(clips):
        heads = [l for l in right if l['bold'] and re.match(r'^(\d+\.|[A-Z])', l['t']) and l['r'].y0 <= clip.y0 + 20 and not BADHEAD.match(l['t'])]
        head = heads[-1]['t'] if heads else last_head
        if heads and re.fullmatch(r'\d+\.', heads[-1]['t']):  # number and title on separate spans
            nxt = [l for l in right if l['bold'] and abs(l['r'].y0 - heads[-1]['r'].y0) < 3 and l is not heads[-1]]
            head = (heads[-1]['t'] + ' ' + nxt[0]['t']) if nxt else head
        subs = [l for l in right if re.match(r'^(\(?\d{1,2}\)|\d+\))\s', l['t']) and abs(l['r'].y0 - clip.y0) < 60]
        sub = min(subs, key=lambda l: abs(l['r'].y0 - clip.y0))['t'] if subs else ''
        if sub:
            cont = [l for l in right if 0 < l['r'].y0 - min(subs, key=lambda l: abs(l['r'].y0 - clip.y0))['r'].y0 < 40 and not re.match(r'^(\(?\d{1,2}\)|\d+\.)', l['t'])]
            sub = norm(' '.join([sub] + [c['t'] for c in cont[:2]]))
        head = re.sub(r'^\d+\.\s*', '', head)
        title = f'Mesin 4BG1: {ROMAN(section.title())} — {head}' if head else f'Mesin 4BG1: {ROMAN(section.title())}'
        if sub:
            title += f' — {sub[:110]}'
        near = ' '.join(l['t'] for l in right if clip.y0 - 30 <= l['r'].y0 <= clip.y1 + 30)
        labels = ' '.join(l['t'] for l in body if l['r'].intersects(clip) and l['r'].x1 < 290 and not re.fullmatch(r'[\d\s]+', l['t']))
        cap = f'Engine Manual Isuzu 4BG1 Tier 2 (EDAG-EN-00), halaman PDF {pno + 1}, bagian {section}. ' + \
              (f'Label gambar: {labels}. ' if labels else '') + f'Teks di samping gambar: {near}'
        kws = ['mesin', 'engine', '4bg1', 'isuzu', 'engine manual', 'manual mesin']
        for rx, w in KW:
            if re.search(rx, (title + ' ' + near), re.I):
                kws += [x for x in w if x not in kws]
        zoom = min(3.0, (2000 if (W > 700 or clip.width > 400) else 1400) / clip.width)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
        img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        buf = io.BytesIO(); img.save(buf, 'WEBP', quality=80, method=6)
        data = buf.getvalue(); h = hashlib.sha256(data).hexdigest()
        fn = f'p{pno + 1:04d}_{h[:8]}.webp'
        open(os.path.join(OUT, fn), 'wb').write(data)
        figs.append(dict(model='ZX138MF-5G', kategori='ENGINE MANUAL', doc_name=DOC, page_num=pno + 1, fig_code=None, kind='component',
                         title=title[:200], caption=cap[:1500], legend=None, keywords=kws[:60], part_numbers=[], width=img.width,
                         height=img.height, bytes=len(data), source_rect=[round(v, 1) for v in clip], source_hash=h, _file=fn))
    heads = [l for l in right if l['bold'] and not BADHEAD.match(l['t'])]
    if heads:
        last_head = re.sub(r'^\d+\.\s*', '', heads[-1]['t'])
cnt = collections.Counter(f['title'] for f in figs)
for f in figs:
    if cnt[f['title']] > 1:
        f['title'] = (f['title'][:185] + f" · hal. {f['page_num']}")
cnt = collections.Counter(f['title'] for f in figs)
seen = collections.Counter()
for f in figs:
    if cnt[f['title']] > 1:
        seen[f['title']] += 1; f['title'] = f"{f['title']} [{seen[f['title']]}]"
    f['storage_path'] = f"zx138mf-5g/{SLUG}/p{f['page_num']:04d}_{slugify(f['title'])}_{f['source_hash'][:8]}.webp"
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
print('figs', len(figs), 'pages', len({f['page_num'] for f in figs}), 'MB', round(sum(f['bytes'] for f in figs) / 1e6, 1))
