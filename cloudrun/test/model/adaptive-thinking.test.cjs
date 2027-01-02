const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

async function check() {
  const { mockDeps, runWithDeps, generateResponse, generateResponseStream, USAGE } = require('../helpers.cjs');
  const row = {id: 1, content: 'Section: Regulator\nPump regulator controls delivery flow.', metadata: {Model:'ZX200-5G', Kategori:'TECHNICAL MANUAL'}, similarity:0.9};
  const q = new Proxy({}, {get: (_, key) => key === 'then' ? ok => Promise.resolve({data:[row],error:null}).then(ok) : () => q});
  for (const [question, need, expected, override, audience = 'technician'] of [
    ['Diagnosa fault code P0087', 'photo', 'medium'],
    ['Harga sensor untuk fault code P0087', 'photo', 'low'],
    ['PN sensor untuk fault code P0087', 'photo', 'low'],
    ['Diagnosa fault code P0087', 'photo', 'low', null, 'customer'],
    ['Jelaskan fungsi pump regulator', 'explain', 'low'],
    ['Berapa kapasitas oli hidrolik?', 'fact', 'low'],
    ['Bagaimana cara mengukur tekanan pilot?', 'procedure', 'low'],
    ['Travel kiri lambat dan boom tidak kuat', 'complaint', 'medium'],
    ['Apa akibatnya jika tekanan pilot turun?', 'analysis', 'medium'],
    ['Drain motor normal, control valve sudah ditukar masih sama', 'result', 'medium'],
    ['Travel kiri lambat dan boom tidak kuat', 'complaint', 'low', 'low'],
  ]) {
    let level;
    const {d} = mockDeps([], {
      audience, thinkOverride:override, supabase:{from:()=>q,rpc:()=>q}, embed:async()=>[0.1],
      rerank:async(_,docs)=>({results:docs.map((_,index)=>({index,score:0.9})),source:'google'}),
      generate:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({shouldSearch:true,searchType:'technical',need,question,optimizedQuery:'pump regulator',asks:[],repeat:false})}]}}]}),
      stream:async(body,model,cb)=>{level=body.generationConfig.thinkingConfig.thinkingLevel;cb({text:'Jawaban uji.',usageMetadata:USAGE,live:true,finishReason:'STOP'});},
    });
    const history = need === 'result' ? [{role:'user',content:'Travel kiri lambat'},{role:'assistant',content:'Cek drain travel motor.'}] : [];
    if (need === 'photo') {
      const photo = [{mimeType:'image/jpeg',data:'AA=='}];
      await runWithDeps(d,()=>generateResponse('ZX200-5G','Test',[],question,photo,()=>{},event=>{
        if (event.type === 'tool_call') throw new Error('photo lookup failed');
      }));
    } else await runWithDeps(d,()=>generateResponseStream('ZX200-5G','Test',history,question,()=>{}));
    assert.equal(level, expected, `${question}: ${level} vs ${expected}`);
  }
}
if (require.main === module) check().catch(e=>{console.error(e);process.exitCode=1;});
module.exports = async () => {
  execFileSync(process.execPath,[__filename],{env:{...process.env,THINKING_DIAGNOSA:'medium'},stdio:'inherit'});
  return true;
};
