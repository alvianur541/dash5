import json, os, sys, time, requests
from gem import embed
FN='https://ipoxxshvtkragylisogv.supabase.co/functions/v1/tmp-fig-upload'
H={'x-upload-token':open('.tok').read().strip(),'Content-Type':'application/json'}
C=json.load(open('out/text_all.json'))
ST='text_state.json'; st=json.load(open(ST)) if os.path.exists(ST) else {'done':0,'ids':[]}
for k in range(st['done'], len(C), 8):
    b=C[k:k+8]; v=embed([c['content'] for c in b])
    rows=[{'content':c['content'],'metadata':{'Model':c['model'],'Kategori':c['kategori']},'embedding':e} for c,e in zip(b,v)]
    r=requests.post(FN,params={'op':'docs'},headers=H,data=json.dumps(rows),timeout=120)
    if r.status_code!=200: raise SystemExit(f'err {r.status_code} {r.text[:300]}')
    st['ids']+=r.json()['ids']; st['done']=k+len(b); json.dump(st,open(ST,'w'))
    print('done',st['done'],flush=True); time.sleep(3)
print('ids',min(st['ids']),max(st['ids']),len(st['ids']))
