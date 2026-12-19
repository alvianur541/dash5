"""Operator's Manual ENMDAZ-ID1-1 (ZX110MF/130/138MF-5G) -> text chunks (JSON).
Usage: python3 -I extract_om_text.py <pdf> <out.json>
"""
import sys, re, json, unicodedata, collections
import pymupdf

PDF, OUT = sys.argv[1:3]
MODEL = 'ZX65USB-5A'
KAT = 'OPERATOR MANUAL'
DOC = "Operator's Manual ZX33U-5A / 38U-5A / 48U-5A / 55U-5A / 65USB-5A (ENMADC-EN1-4, Apr 2016)"
LBL = re.compile(r'^(S|\d{1,2})-\d{1,3}$')
FIG = re.compile(r'^[A-Z][A-Z0-9]{0,5}-\d{2}(-\d{2,3})?[A-Z]?$|^[A-Z]{1,4}-\d{3,4}[A-Z]?$')
SKIP_SECT = {'CONTENTS', 'INDEX'}
ICON = {'d': 'CAUTION', 'f': 'NOTE', 'e': 'WARNING', 'c': 'DANGER'}


def clean(s):
    s = unicodedata.normalize('NFKC', s)
    s = ''.join(ch for ch in s if not (0xE000 <= ord(ch) <= 0xF8FF) and (ch in '\n\t' or ord(ch) >= 32))
    return s.replace('\t', ' ')


def shaded(page):
    out = []
    for d in page.get_drawings():
        f = d.get('fill')
        if f and max(f) < 0.95:
            for it in d['items']:
                if it[0] == 're':
                    r = pymupdf.Rect(it[1])
                elif it[0] == 'qu':
                    r = it[1].rect
                else:
                    continue
                if r.width > 3 and r.height > 3:
                    out.append(r)
    return out


def table_text(t, shades):
    rows = []
    for r in t.rows:
        cells = []
        for cb in r.cells:
            if cb is None:
                continue
            cr = pymupdf.Rect(cb)
            cells.append(cr)
        rows.append(cells)
    data = t.extract()
    lines = []
    for ri, row in enumerate(data):
        vals = []
        cidx = 0
        for ci, v in enumerate(row):
            if v is None:
                continue
            v = re.sub(r'\s+', ' ', clean(v)).strip()
            if not v:
                cb = t.rows[ri].cells[ci]
                if cb and any(pymupdf.Rect(cb).contains(pymupdf.Point((cb[0] + cb[2]) / 2, (cb[1] + cb[3]) / 2)) and
                              s.contains(pymupdf.Point((cb[0] + cb[2]) / 2, (cb[1] + cb[3]) / 2)) for s in shades):
                    v = '●'
            vals.append(v)
        if any(vals):
            lines.append(' | '.join(vals))
    return lines


doc = pymupdf.open(PDF)
topics = []  # dict(sec, head, labels, lines)
cur = None
for pno in range(1, len(doc)):
    page = doc[pno]
    D = page.get_text('dict')
    L = []
    for b in D['blocks']:
        if b['type']:
            continue
        for l in b['lines']:
            sp = [s for s in l['spans'] if s['text'].strip()]
            if not sp:
                continue
            L.append(dict(r=pymupdf.Rect(l['bbox']), sp=sp))
    sec = ''
    for l in L:
        s = l['sp'][0]
        if l['r'].y1 < 92 and s['size'] >= 13 and 'Bold' in s['font']:
            sec = clean(''.join(x['text'] for x in l['sp'])).strip()
            break
    lbl = next((clean(''.join(x['text'] for x in l['sp'])).strip() for l in L if l['r'].y0 > 770 and
                LBL.match(clean(''.join(x['text'] for x in l['sp'])).strip())), None)
    if not sec or sec in SKIP_SECT or not lbl:
        continue
    tabs = [t for t in page.find_tables().tables if len(t.extract()) >= 2]
    trects = [pymupdf.Rect(t.bbox) for t in tabs]
    shades = shaded(page) if tabs else []
    if any(clean(''.join(x['text'] for x in l['sp'])).strip() == 'MEMO' for l in L if 90 < l['r'].y0 < 140) and \
            sum(1 for l in L if 92 < l['r'].y0 < 775) <= 2:
        continue
    nums = [pymupdf.Rect(b['bbox']) for b in D['blocks'] if b['type'] == 1 and (b['bbox'][2] - b['bbox'][0]) < 30]
    items = []  # (y, x, kind, payload)
    for t, tr in zip(tabs, trects):
        items.append(dict(r=tr, kind='table', lines=table_text(t, shades)))
    for l in L:
        r = l['r']
        if r.y0 < 92 or r.y0 > 775:
            continue
        if any(tr.contains(pymupdf.Point((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)) for tr in trects):
            continue
        sp = l['sp']
        size = max([s['size'] for s in sp if 'HCMChar' not in s['font']] or [0])
        txt = ''
        for s in sp:
            if 'HCMChar' in s['font']:
                continue
            else:
                txt += s['text']
        txt = re.sub(r'\s+', ' ', clean(txt)).strip()
        if not txt or FIG.match(txt):
            continue
        if size < 9.5:
            continue  # figure labels / callouts
        bold = all('Bold' in s['font'] for s in sp if 'HCMChar' not in s['font'])
        boxed = bold and size >= 9.5 and len(txt) < 60 and not txt.startswith('---') and any(abs(n.y0 - r.y0) < 8 and -1 <= r.x0 - n.x1 < 15 for n in nums)
        kind = 'head' if ((size >= 11.5 and bold) or boxed) and not re.match(r'(CAUTION|WARNING|DANGER|NOTE|IMPORTANT)\b', txt) else 'text'
        if txt.startswith(':'):
            txt = '* ' + txt[1:].strip()
        items.append(dict(r=r, kind=kind, t=txt, italic=any('It' in s['font'] for s in sp)))
    # reading order: bands split by full-width items, then column, then y
    full = sorted(i['r'].y0 for i in items if i['r'].x0 < 200 and i['r'].x1 > 400)

    def key(i):
        r = i['r']
        band = sum(1 for y in full if y < r.y0 - 1)
        isfull = r.x0 < 200 and r.x1 > 400
        col = 0 if isfull or r.x0 < 297 else 1
        return (band, col, r.y0, r.x0)
    items.sort(key=key)
    for it in items:
        if it['kind'] == 'head':
            if cur and cur['sec'] == sec and not cur['lines'] and cur['head']:
                cur['head'] += ' ' + it['t']; continue
            cur = dict(sec=sec, head=it['t'] if it['t'] != 'MEMO' else '', labels=[lbl], lines=[])
            topics.append(cur); continue
        if cur is None or cur['sec'] != sec:
            cur = dict(sec=sec, head='', labels=[lbl], lines=[])
            topics.append(cur)
        if lbl not in cur['labels']:
            cur['labels'].append(lbl)
        if it['kind'] == 'table':
            cur['lines'] += ['[Tabel]'] + it['lines'] + ['[/Tabel]']
        else:
            cur['lines'].append(it['t'])


def join_lines(ls):
    out = []
    for t in ls:
        if out and not re.match(r'^(\d+\.|•|·|-|CAUTION|NOTE|WARNING|DANGER|IMPORTANT|\[)', t) and not out[-1].endswith(('.', ':', ']')) \
                and not out[-1].startswith('[') and not out[-1].startswith(('|',)) and ' | ' not in out[-1]:
            out[-1] += ' ' + t
        else:
            out.append(t)
    return '\n'.join(out)


# merge small topics within a section; split big ones
chunks = []
buf = None
for tp in topics:
    body = join_lines(tp['lines']).strip()
    if not body and not tp['head']:
        continue
    block = (f"## {tp['head']}\n" if tp['head'] else '') + body
    if buf and buf['sec'] == tp['sec'] and len(buf['text']) + len(block) < 3200 and len(buf['text']) < 1200:
        buf['text'] += '\n\n' + block; buf['heads'].append(tp['head']); buf['labels'] += [l for l in tp['labels'] if l not in buf['labels']]
        continue
    buf = dict(sec=tp['sec'], heads=[tp['head']], labels=list(tp['labels']), text=block)
    chunks.append(buf)

final = []
for c in chunks:
    parts = [c['text']]
    if len(c['text']) > 6000:
        paras, parts, acc = c['text'].split('\n'), [], ''
        for p in paras:
            if len(acc) + len(p) > 4500 and acc:
                parts.append(acc); acc = ''
            acc += ('\n' if acc else '') + p
        if acc:
            parts.append(acc)
    for k, p in enumerate(parts):
        heads = [h for h in c['heads'] if h]
        title = ' / '.join(heads[:4]) or c['sec'].title()
        if len(parts) > 1:
            title += f' (bagian {k + 1}/{len(parts)})'
        pages = c['labels'][0] + (f" s/d {c['labels'][-1]}" if len(c['labels']) > 1 else '')
        content = (f"Section: {c['sec']} - {title}\nModel: {MODEL}\nKategori: {KAT}\nDocument: {DOC}\n\n"
                   f"Berlaku  : ZX33U-5A, ZX38U-5A, ZX48U-5A, ZX55U-5A, ZX65USB-5A (satu manual untuk 5 model; bila nilai beda per model, lihat kolom ZX65USB-5A)\n"
                   f"Bab      : {c['sec']}\nHalaman  : {pages}\n\n{p}")
        final.append(dict(model=MODEL, kategori=KAT, content=content[:8000]))
json.dump(final, open(OUT, 'w'), ensure_ascii=False, indent=1)
L = [len(f['content']) for f in final]
print('chunks', len(final), 'chars', sum(L), 'min', min(L), 'max', max(L), 'avg', sum(L) // len(L))
print(collections.Counter(f['content'].split('\n')[0].split(' - ')[0] for f in final))
