import os, json, time, requests
KEY=os.environ['GEMINI_API_KEY']
URL=f"https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key={KEY}"
def embed(texts, task='RETRIEVAL_DOCUMENT', title=None):
    reqs=[]
    for t in texts:
        r={'model':'models/gemini-embedding-001','content':{'parts':[{'text':t}]},'taskType':task,'outputDimensionality':3072}
        if title: r['title']=title
        reqs.append(r)
    for a in range(6):
        resp=requests.post(URL,json={'requests':reqs},timeout=180)
        if resp.status_code==200: return [e['values'] for e in resp.json()['embeddings']]
        print('status',resp.status_code,resp.text[:200]); time.sleep(20*(a+1))
    raise SystemExit('embed failed')
