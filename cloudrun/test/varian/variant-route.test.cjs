const assert = require('node:assert/strict');
const app = require('../../dist/orchestrator.cjs');
module.exports = async () => {
  const unit = 'ZX200-5G', small = 'ZX138MF-5G';
  const rows = [{id:11266, metadata:{Model:unit,Kategori:'TECHNICAL NEWS'}, content:'ZX210F-5G | 69647 ~ 69661 | Ya | Ya | Ya'},
    {id:10722,metadata:{Model:small,Kategori:'PARTS CATALOG'},content:'ZX130-5G / ZX138MF-5G PN 9999999'}];
  async function ask(model,q,prior='',image=false) {
    const deps = {manual:()=>rows,meta:{},usage:app.newUsage(),audience:'technician',generate:async()=>{throw Error('no AI')},
      stream:async(body,name,cb)=>cb({text:'Selesai.',live:true,finishReason:'STOP'})};
    const history = prior ? [{role:'user',content:prior}] : [];
    let output=''; const chunk = s=>{output+=s};
    const answer = await app.runWithDeps(deps,()=>image ? app.generateResponse(model,'Test',history,q,[{mimeType:'image/jpeg',data:'AA=='}],chunk) : app.generateResponseStream(model,'Test',history,q,chunk));
    assert.equal(answer,output); return answer;
  }
  assert.match(await ask(unit,'ZX210F-5G S/N 69650 pakai cylinder apa?'),/HENGLI/);
  assert.match(await ask(unit,'ZX210F silinder boom apa?'),/S\/N/);
  assert.match(await ask(unit,'69650','ZX210F silinder boom apa?'),/HENGLI/);
  assert.match(await ask(unit,'ZX210F S/N 69650 pakai cylinder apa?', '',true),/HENGLI/);
  for (const [folder, q, prior] of [[small,'PN filter ZX110MF-5G'],[small,'kalau PN filter oli?','berapa rpm ZX110MF-5G'],[small,'ZX110 tekanan pilot?'],
    [unit,'Perbedaan unit ini dengan kelas zx210'],[unit,'ZX210F swing lemah'],[unit,'Yg -5G','Perbedaan unit ini dengan kelas zx210F']])
    assert.doesNotMatch(await ask(folder,q,prior),/belum terverifikasi|Model unit mana|non-MF|belum tersedia\. Unit/,q);
  assert.match(await ask(small,'ZX210F engine lemah'),/memakai manual \*\*ZX200-5G\*\*.*Ganti dulu unitnya/s);
  assert.match(await ask(small,'PC200 engine lemah'),/Manual \*\*PC200\*\* belum tersedia/);
  assert.doesNotMatch(await ask(unit,'ZX210F S/N 69650 dan SN 69670 cylinder apa?'),/HENGLI/);
  assert.doesNotMatch(await ask(unit,'69670','ZX210F SN 69650 pakai cylinder apa?'),/HENGLI/);
  assert.match(await ask(unit,'ZX210F-6 cylinder apa?'),/generasi/);
  const table = (models, value) => `### Operational Performance Standard Table (${models})\n\nENGINE SPEED | min | T4-3-1\nFast Idle Speed (with ECO control deactivated) | min | ${value} | Control Lever: Neutral`;
  const manual = [1988,1989].map((id,i) => ({ id, metadata:{Model:small,Kategori:'TECHNICAL MANUAL'},
    content:`Section: SECTION 4 OPERATIONAL PERFORMANCE TEST - Group 2 Standard\n\n${i ? table('ZX110MF-5G','1900±50') : table('ZX130-5G, ZX138MF-5G','2100±50')}` }));
  const query = data => { const chain = new Proxy(() => {}, { get:(_, k) => k === 'then' ? resolve => resolve({ data, error:null }) : () => chain }); return chain; };
  const run = async (q, history = []) => {
    let sent, output = '';
    const deps = { manual:()=>manual, usage:app.newUsage(), meta:{}, audience:'technician', figures:{enabled:false},
      supabase:{ from:()=>query(manual), rpc:()=>query(manual.map(r=>({...r, similarity:0.9}))) },
      embed:async()=>Array(3072).fill(0.1), rerank:async(_, docs, n)=>({ results:docs.slice(0,n).map((_, index)=>({ index, score:0.9 })), source:'google' }),
      generate:async()=>{throw Error('no AI')}, webPrice:async()=>[],
      stream:async(body,model,cb)=>{ sent = body; cb({ text:'Fast idle speed 1900±50 min⁻¹.', live:true, finishReason:'STOP' }); } };
    const answer = await app.runWithDeps(deps,()=>app.generateResponseStream(small,'Test',history,q,s=>{output+=s}));
    return { answer, output, meta:deps.meta, system:sent?.systemInstruction.parts[0].text ?? '', data:sent?.contents.at(-1).parts.at(-1).text ?? '' };
  };
  const own = await run('ZX110MF-5G fast idle engine speed berapa rpm?');
  assert.match(own.system,/# VARIAN UNIT[\s\S]*ZX110MF-5G[\s\S]*Jangan menolak/);
  assert.match(own.data,/\[DATA KHUSUS ZX110MF-5G\][\s\S]*1900±50/);
  assert.doesNotMatch(own.data.split('[DATA KHUSUS')[1],/2100/);
  assert.match(own.data,/untuk ZX130-5G, ZX138MF-5G, bukan ZX110MF-5G/);
  assert.match(own.answer,/Acuan: manual \*\*ZX138MF-5G\*\*, satu keluarga dengan \*\*ZX110MF-5G\*\*\.$/);
  assert.equal(own.answer, own.output);
  assert.equal(own.meta.cacheable, false);
  assert.equal(own.meta.variant, 'ZX110MF-5G');
  const again = await run('fast idle engine speed berapa rpm?', [{role:'user',content:'ZX110MF-5G boom lambat'},{role:'assistant',content:own.answer}]);
  assert.match(again.data,/DATA KHUSUS ZX110MF-5G/);
  assert.doesNotMatch(again.answer,/Acuan:/);
  const plain = await run('fast idle engine speed berapa rpm?');
  assert.doesNotMatch(plain.system + plain.data + plain.answer,/VARIAN UNIT|DATA KHUSUS|bukan ZX110MF|Acuan: manual/);
  assert.equal(plain.meta.variant, undefined);
  return true;
};
