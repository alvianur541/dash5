const assert = require('node:assert/strict');
const app = require('../dist/orchestrator.cjs');
module.exports = async () => {
  const unit = 'ZX200-5G', small = 'ZX138MF-5G';
  const rows = [{id:11266, metadata:{Model:unit,Kategori:'TECHNICAL NEWS'}, content:'ZX210F-5G | 69647 ~ 69661 | Ya | Ya | Ya'},
    {id:10722,metadata:{Model:small,Kategori:'PARTS CATALOG'},content:'ZX130-5G / ZX138MF-5G PN 9999999'}];
  async function ask(model,q,prior='',image=false) {
    const deps = {manual:()=>rows,meta:{},usage:app.newUsage(),audience:'technician',generate:async()=>{throw Error('no AI')}};
    const history = prior ? [{role:'user',content:prior}] : [];
    let output=''; const chunk = s=>{output+=s};
    const answer = await app.runWithDeps(deps,()=>image ? app.generateResponse(model,'Test',history,q,[{mimeType:'image/jpeg',data:'AA=='}],chunk) : app.generateResponseStream(model,'Test',history,q,chunk));
    assert.equal(answer,output); return answer;
  }
  assert.match(await ask(unit,'ZX210F-5G S/N 69650 pakai cylinder apa?'),/HENGLI/);
  assert.match(await ask(unit,'ZX210F silinder boom apa?'),/S\/N/);
  assert.match(await ask(unit,'69650','ZX210F silinder boom apa?'),/HENGLI/);
  assert.match(await ask(unit,'ZX210F S/N 69650 pakai cylinder apa?', '',true),/HENGLI/);
  assert.match(await ask(small,'PN filter ZX110MF-5G'),/belum terverifikasi/);
  assert.match(await ask(small,'kalau PN filter oli?', 'berapa rpm ZX110MF-5G'),/ZX110MF-5G/);
  assert.match(await ask(small,'ZX110 tekanan pilot?'),/non-MF/);
  assert.doesNotMatch(await ask(unit,'ZX210F S/N 69650 dan SN 69670 cylinder apa?'),/HENGLI/);
  assert.doesNotMatch(await ask(unit,'69670','ZX210F SN 69650 pakai cylinder apa?'),/HENGLI/);
  assert.match(await ask(small,'travel fast berapa detik?', 'ZX110MF-5G boom raise?'),/ZX110MF-5G/);
  assert.match(await ask(unit,'ZX210F-6 cylinder apa?'),/generasi/);
  const source = '### Main Pump Flow Rate Measurement\n### Evaluation:\n- **Ns** : Specified Engine Speed:\n  - ZX110MF-5G: 1750 min⁻¹\n  - ZX130-5G: 1950 min⁻¹';
  for (const rpm of ['1750','1950']) {
    let input, output = '';
    const deps = { usage:app.newUsage(),meta:{},supabase:{from:()=>({select(){return this},contains(){return this},in(){return this},limit(){return {data:[{id:2032,content:source,metadata:{Model:small,Kategori:'TECHNICAL MANUAL'}}]}}})},
      stream:async(body,model,cb)=>{input=JSON.stringify(body.contents);cb({text:`Ns ${rpm} rpm`,live:true,finishReason:'STOP'});} };
    await app.runWithDeps(deps,()=>app.generateResponseStream(small,'Test',[],'ZX110MF-5G berapa rpm mesin?',s=>{output+=s}));
    assert.match(input,/1750/); assert.doesNotMatch(input,/1950/); assert.doesNotMatch(output,/1950/);
    if (rpm==='1750') assert.match(output,/1750/);
  }
  return true;
};
