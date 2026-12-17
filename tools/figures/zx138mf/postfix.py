import json, re, sys, unicodedata, collections
path = sys.argv[1]
figs = json.load(open(path))
def fx(t):
    t = unicodedata.normalize('NFKC', t)
    t = re.sub(r'\b(ZX\d{3}\w*)-\s?5G\s?/\s?(\d{3}\w*)-\s?5G', r'\1-5G, ZX\2-5G', t)
    t = re.sub(r'\b(ZX\d{3}\w*)-\s?5G\s?/\s?(\d{3}\w*)-\s?5G', r'\1-5G, ZX\2-5G', t)
    t = re.sub(r'(ZX\w+)-\s+5G', r'\1-5G', t)
    return t
def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')
cnt = collections.Counter()
for f in figs:
    t = fx(f['title'])
    t = re.sub(r'\s+[jlm]\s?:\s?[^()]*?(?=\s\(|$)', '', t)   # drop wrench/torque spec fragments
    f['title'] = t[:200]
    f['caption'] = fx(f['caption'])
    if f.get('legend'): f['legend'] = fx(f['legend'])
    cnt[f['title']] += 1
seen = collections.Counter()
for f in figs:
    if cnt[f['title']] > 1 and f.get('fig_code') and f['fig_code'] not in f['title']:
        f['title'] = (f['title'] + ' · ' + f['fig_code'])[:200]
    pre = f['storage_path'].rsplit('/', 1)[0]
    f['storage_path'] = f"{pre}/p{f['page_num']:04d}_{slugify(f['title'])}_{f['source_hash'][:8]}.webp"
assert len({f['storage_path'] for f in figs}) == len(figs)
json.dump(figs, open(path, 'w'), ensure_ascii=False, indent=1)
fam = lambda s: {m[0].upper() + m[1] for m in re.findall(r'\b(ZX|ZAXIS|ZW|KCM)[\s-]*(\d{2,3})', s, re.I)}
bad = [f['title'] for f in figs if fam(f['title']) and 'ZX138' not in fam(f['title'])]
print('n', len(figs), 'judul unit lain (akan disaring app):', len(bad))
for b in bad[:12]: print('  ', b)
