import json, os, sys, time, re, requests
sys.path.insert(0, os.path.dirname(__file__))
from gem import embed

FN = 'https://ipoxxshvtkragylisogv.supabase.co/functions/v1/tmp-fig-upload'
TOK = open('.tok').read().strip()
H = {'x-upload-token': TOK}
DIRS = ['out/pc_e1', 'out/pc_eg1', 'out/cir', 'out/om', 'out/tafa', 'out/wafa']
STATE = 'upload_state.json'
st = json.load(open(STATE)) if os.path.exists(STATE) else {'uploaded': [], 'rows': []}

figs = []
for d in DIRS:
    for f in json.load(open(f'{d}/figs.json')):
        f['_dir'] = d
        f['title'] = f['title'][:200]
        f['caption'] = f['caption'][:4000]
        figs.append(f)
paths = [f['storage_path'] for f in figs]
assert len(paths) == len(set(paths)), 'dup paths'
for f in figs:
    assert re.fullmatch(r'[a-z0-9-]+/[a-z0-9-]+/[a-z0-9_.-]+\.webp', f['storage_path']), f['storage_path']
    assert f['bytes'] <= 1048576 and len(f['keywords']) <= 60, f['storage_path']
print('total', len(figs))

for i, f in enumerate(figs):
    if f['storage_path'] in st['uploaded']:
        continue
    data = open(f"{f['_dir']}/{f['_file']}", 'rb').read()
    for a in range(4):
        r = requests.post(FN, params={'path': f['storage_path']}, headers=H, data=data, timeout=60)
        if r.status_code == 200:
            break
        print('upload err', r.status_code, r.text[:200]); time.sleep(3)
    else:
        raise SystemExit('upload failed')
    st['uploaded'].append(f['storage_path'])
    if i % 50 == 0:
        json.dump(st, open(STATE, 'w')); print('uploaded', len(st['uploaded']))
json.dump(st, open(STATE, 'w'))
print('uploaded all', len(st['uploaded']))


def etext(f):
    return f"{f['model']} {f['kategori']}: {f['title']}\n{f['caption']}\nKata kunci: {', '.join(f['keywords'])}"


todo = [f for f in figs if f['storage_path'] not in st['rows']]
B = 20
for k in range(0, len(todo), B):
    batch = todo[k:k + B]
    vecs = embed([etext(f) for f in batch])
    rows = []
    for f, v in zip(batch, vecs):
        rows.append({c: f.get(c) for c in ['model', 'kategori', 'doc_name', 'page_num', 'fig_code', 'kind', 'title', 'caption', 'legend',
                                            'part_numbers', 'keywords', 'storage_path', 'width', 'height', 'bytes', 'source_rect', 'source_hash']}
                    | {'focus': [], 'enabled': True, 'embedding': v})
    for j in range(0, len(rows), 10):
        r = requests.post(FN, params={'op': 'rows'}, headers=H | {'Content-Type': 'application/json'}, data=json.dumps(rows[j:j + 10]), timeout=120)
        if r.status_code != 200:
            raise SystemExit(f'rows err {r.status_code} {r.text[:300]}')
    st['rows'] += [f['storage_path'] for f in batch]
    json.dump(st, open(STATE, 'w'))
    print('rows', len(st['rows']))
    time.sleep(4)
print('done')
