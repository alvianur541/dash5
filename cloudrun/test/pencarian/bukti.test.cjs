const fs = require('fs');
const path = require('path');
const blok = [
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Exact claim grounding');
     const docs=[{document_id:1,model:'ZX48U-5A',source:'BROSUR MANUAL',section:'Hydraulic',document:null,evidence_role:'numeric',content:'Boom cylinder bore: 90 mm\nArm cylinder bore: 80 mm\nEngine oil refill: 8.6 L\nEngine oil change: 7.4 L'}];
     const cek=(teks,sumber=docs,unit='ZX48U-5A',teknisi='')=>b.auditMeasurements(teks,sumber,unit,teknisi).unknown;
     t(cek('Boom cylinder bore: `90 mm`')===0,'same component and unit in the manual is supported');
     t(cek('Arm cylinder bore: 90 mm')===1,'number elsewhere cannot support wrong component');
     t(cek('Boom cylinder: 90 MPa')===1,'unit cannot be borrowed');
     t(cek('Boom cylinder bore: 90 mm',docs,'ZX200-5G')===1,'model isolation');
     const tabel=[{...docs[0],section:'Spec',content:'Item | Standard (mm) | Limit (mm)\nOperating weight kg: 19 800\nJournal | 79.905 to 79.925 | 79.85\nSet pressure .........44.6±1.0 MPa\nSuhu (oC) | 60 (140oF) | 80 (176oF)\nTahanan (Ω) | 56.3 | 29.5\nEngine 2,300 min-1: 1.3~1.6 MPa'}];
     t(cek('Standard: `79.905–79.925 mm` | Limit: `79.85 mm`',tabel)===0,'satuan di judul kolom, angka di baris tabel');
     t(cek('Berat 19800 kg, putaran 2.300 rpm, tekanan `44.6±1.0 MPa` dan 1,3–1,6 MPa',tabel)===0,'beda cara menulis ribuan, desimal, dan rentang bukan angka asing');
     t(cek('| 60 °C | 56.3 Ω |',tabel)===0,'tabel suhu dan tahanan dikenali');
     t(cek('Standard: 79.915 mm',tabel)===1&&cek('Set pressure 45.6 MPa',tabel)===1,'angka yang tidak ada di manual tetap ketahuan');
     t(cek('| 65A | `4365826` | O-RING | 1 |',tabel)===0,'nomor item part bukan ampere');
     t(cek('Hasil ukur 66 mm',docs,'ZX48U-5A','tadi saya ukur 66 mm')===0&&cek('Standar: 66 mm',docs,'ZX48U-5A','tadi saya ukur 66 mm')===1,'angka teknisi boleh diulang tetapi bukan standar');
     const torqueDoc={document_id:9436,model:'ZW140',source:'WORKSHOP MANUAL',section:'GENERAL - TIGHTENING (Tightening Torque Specifications)',document:null,evidence_role:'numeric',content:fs.readFileSync(path.join(__dirname,'../fixtures/zw140-tightening-torque.txt'),'utf8')};
     const torqueAnswer='Torsi pengencangan untuk HST Motor mounting bolts ZW140 adalah:\n\nTorsi: 232 N⋅m (24 kgf⋅m, 170 lbf⋅ft)\nUkuran Baut (Bolt Diameter): 16 mm\nUkuran Kunci (Wrench Size): 24 mm\nJumlah (Quantity): 8 baut';
     const audit=b.auditMeasurements(torqueAnswer,[torqueDoc],'ZW140');
     t(audit.checked===5 && audit.supported===5 && audit.unknown===0,
       'multiline HST torque answer inherits its component and validates values against the same table row');
     for (const value of ['5 V','172 ohm','0–1 MPa','24 mV']) {
       const miss=b.auditMeasurements(value, [], 'ZX200-5G');
       t(miss.checked===1 && miss.unknown===1, 'missing measurement is audited: '+value);
     }
     for (const request of ['Berikan fotonya','Kirim fotonya','Lihatkan gambar sensornya']) {
       t(b.drawingOnlyRequest(request), 'visual continuation: '+request);
     }
     t(!b.drawingOnlyRequest('lihatkan gambar sensor coolant'), 'preserve explicit new subject');
     const { d: clarification } = b.mockDeps([]);
     const prompt = await b.runWithDeps(clarification, () => b.generateResponseStream('ZX200-5G','',[],'Berapa torque crankshaft?',()=>{}));
     t(clarification.meta.route==='clarify_fastener' && prompt.includes('pulley') && !/\d/.test(prompt),'ambiguous torque asks which fastener without an unsupported number');
     const verifyPart = b.answerGuard(null,'ZX200-5G','part number filter','id','Section: filter\nKategori: PARTS CATALOG\n1 | 9123456 | FILTER',false);
     t(verifyPart('PN 9123456').withheld===0 && verifyPart('PN 9123457').withheld===1,'literal PN must match the catalog');
     verifyPart('| Item | Part number | Qty |');
     verifyPart('| --- | --- | --- |');
     t(!verifyPart('| 1 | 9123457 | 1 |').text.includes('9123457'),'suppress unverified PN in a Markdown column');
     const diagnosis = b.answerGuard(null,'ZX200-5G','ga short ke body','id','',true);
     t(!diagnosis('Koil motor dipastikan bagus.').text.includes('dipastikan bagus'),'a partial observation cannot certify the whole component');
     const guard = b.guardMeasurements(docs, 'ZX48U-5A', 'hasil ukur 66 mm', 'id');
     t(guard('Boom cylinder bore: **90 mm**.').withheld===0, 'keeps the sourced bore');
     t(guard('Boom cylinder bore: 80 mm.').withheld===1, 'rejects a source value for the neighboring component');
     t(guard('Boom cylinder stroke: 90 mm.').withheld===1, 'rejects a value when the sourced attribute is different');
     t(guard('Hasil ukur tercatat 66 mm.').withheld===0 && guard('Spesifikasi bore: 66 mm.').withheld===1,
       'technician measurement is preserved as observation only');
     const pressure = b.guardMeasurements([{ ...docs[0], section:'Pump pressure', content:'Pump 2 Neutral: 0 to 1 MPa\nPump 2 Full Stroke: 2.9 to 3.9 MPa\nOil temperature: 50±5 °C' }], 'ZX48U-5A', 'Tekanan pompa 2', 'id');
     t(pressure('Tekanan pompa 2 saat netral: 0–1 MPa.').withheld===0, 'preserves the actual pressure range across dash formats');
     t(pressure('Tekanan pompa 1 saat netral: 0–1 MPa.').withheld===1 && pressure('Tekanan pompa 2 saat netral: 2,9–3,9 MPa.').withheld===1,
       'rejects the same unit and value under a different pump or control position');
     t(pressure('Tekanan: 0–3,9 MPa.').withheld===1 && pressure('Test pada 5 °C.').withheld===1, 'endpoints and tolerance do not license a new range or nominal');
     const tableGuard = b.guardMeasurements([torqueDoc], 'ZW140', 'Torsi HST motor', 'en');
     t(tableGuard('HST motor torque: 232 N⋅m (24 kgf⋅m, 170 lbf⋅ft).').withheld===0, 'all torque units source from the tightening table');
     const metadata = { Model: 'ZX48U-5A', Kategori: 'WORKSHOP MANUAL' };
     const row = { id: 1, metadata, content: 'Section: CYLINDER SPECIFICATIONS\nModel: ZX48U-5A\nKategori: WORKSHOP MANUAL\nBoom cylinder bore: 90 mm\nArm cylinder bore: 80 mm' };
     const query = { select(){return query}, contains(){return query}, ilike(){return query}, filter(){return query}, limit(){return query},
       then(resolve){return Promise.resolve({ data: [], error: null }).then(resolve)} };
     const streamed = [];
     const { d } = b.mockDeps([[]], {
       supabase: { from: () => query, rpc: async name => ({ data: name === 'match_documents_keyword_ranked' ? [row] : [], error: null }) },
       generate: async () => ({ candidates:[{ content:{ parts:[{text:'{"shouldSearch":true,"searchType":"technical","optimizedQuery":"boom cylinder bore diameter"}'}] } }] }),
       rerank: async () => ({source:'google', results:[{index:0,score:0.95}]}),
       stream: async (_body, _model, send) => {
         send({text:'Boom cylinder bore: 8'});
         t(streamed.length===0, 'partial numeric line is held until it can be checked');
         send({text:'0 mm.\nSesuai manual, boom cylinder bore: 90 mm.', finishReason:'STOP'});
       },
     });
     process.env.GROUNDING_MASK = 'on';
     let answer;
     try {
       answer = await b.runWithDeps(d, () => b.generateResponseStream('ZX48U-5A', 'Teknisi', [], 'berapa diameter bore boom cylinder', part => streamed.push(part)));
     } finally { delete process.env.GROUNDING_MASK; }
     t(streamed.join('')===answer && !answer.includes('80 mm') && answer.includes('90 mm') && d.meta.groundingUnknown>0 && d.meta.cacheable!==true,
       'GROUNDING_MASK=on: keeps valid values, masks the conflicting value in SSE and final, and skips cache');
     const streamed2 = [];
     const { d: d2 } = b.mockDeps([[]], {
       supabase: { from: () => query, rpc: async name => ({ data: name === 'match_documents_keyword_ranked' ? [row] : [], error: null }) },
       generate: async () => ({ candidates:[{ content:{ parts:[{text:'{"shouldSearch":true,"searchType":"technical","optimizedQuery":"boom cylinder bore diameter"}'}] } }] }),
       rerank: async () => ({source:'google', results:[{index:0,score:0.95}]}),
       stream: async (_body, _model, send) => {
         send({text:'Boom cylinder bore: 8'});
         t(streamed2.join('').includes('Boom cylinder bore: 8'), 'explicit audit mode: text streams immediately without waiting for the line to end');
         send({text:'0 mm.\nSesuai manual, boom cylinder bore: 90 mm.', finishReason:'STOP'});
       },
     });
     process.env.GROUNDING_MASK = "off";
     let answer2;
     try { answer2 = await b.runWithDeps(d2, () => b.generateResponseStream('ZX48U-5A', 'Teknisi', [], 'berapa diameter bore boom cylinder', part => streamed2.push(part))); } finally { delete process.env.GROUNDING_MASK; }
     t(!answer2.includes('belum terverifikasi') && answer2.includes('80 mm') && d2.meta.groundingUnknown>0 && d2.meta.cacheable!==true,
       'explicit audit mode: unverified value is only counted (no cache), the answer line is not replaced');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Claim-level prompt safeguards');
     for(const m of ['ZX200-5G','ZX138MF-5G','ZX48U-5A','ZX65USB-5A','ZW140','KCM 60ZV']){
     const p=b.SYSTEM_PROMPT(m);
     t(!p.includes('dealer stock') && p.includes('legend pada dokumen'),'service code source-scoped '+m);
     t(p.includes('Skor relevansi tidak membuktikan diagnosis') && !p.includes('Tanpa caveat (HIGH) → jawab tegas, tanpa hedge, tanpa reminder verifikasi.'),'retrieval confidence not diagnosis certainty '+m);
     t(p.includes('Jangan mengganti PN literal') && p.includes('komponen + atribut + nilai + satuan + kondisi'),'literal PN and exact measurement guard '+m);
     }
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b = require('../helpers.cjs');
    const rows = [{ id:9590, content:'Section: CYLINDER LIFT ARM\nModel: ZW140\nKategori: PARTS CATALOG\n01 | 263E8-47231 | SEAL KIT | qty:1', metadata:{Model:'ZW140',Kategori:'PARTS CATALOG'}, similarity:.8 }];
    const db = () => { const q={ select(){return q},contains(){return q},ilike(){return q},filter(){return q},limit(){return q},or(){return q},then(f){return Promise.resolve({data:rows,error:null}).then(f)} }; return {from:()=>q,rpc:async()=>({data:rows,error:null})}; };
    module.exports = async () => {
     const {t,done}=b.suite('Confidence provenance (offline providers)');
     const {d}=b.mockDeps([], {supabase:db(),embed:async()=>[.1],rerank:async(_q,docs)=>({results:docs.map((_,index)=>({index,score:.2})),source:'google'}),generate:async()=>({candidates:[{content:{parts:[{text:'["lift cylinder part number", "lift cylinder seal kit price"]'}]}}]})});
     const r=await b.runWithDeps(d,()=>b.resolvePartsQuery('part number lift cylinder',[],'ZW140',undefined,'lift cylinder part number',false));
     t(r.confidence==='medium' && r.evidence?.[0]?.document_id===9590,'parts preserve confidence and actual document id');
     const m=await b.runWithDeps(d,()=>b.resolveMultiAspectQuery('part number lift cylinder dan seal kit',[],'ZW140'));
     t(m.aspectConfidence?.length===2 && m.aspectConfidence.every(a=>a.status==='found'),'shared evidence supports both aspects, not a false missing after dedupe');
     t(m.confidence && m.evidence?.length>0,'multi-aspect preserves confidence and document boundaries');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Engine section pin keeps source id');
     const row={id:543,content:'Section: CRANKSHAFT\nModel: ZX200-5G\nKategori: ENGINE PARTS CATALOG\nPiston kit',metadata:{Model:'ZX200-5G',Kategori:'ENGINE PARTS CATALOG'}};
     const q={select(){return q},contains(){return q},filter(){return q},limit(){return q},then(f){return Promise.resolve({data:[row]}).then(f)}};
     const {d}=b.mockDeps([],{supabase:{from:()=>q}});
     const r=await b.runWithDeps(d,()=>b.engineSectionRows('piston','ZX200-5G'));
     t(r[0]?.id===543,'engine title pin preserves full original record');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const { rankAndSelect, runWithDeps, mockDeps, suite } = require('../helpers.cjs');
    module.exports = async () => {
      const { t, done } = suite('Structured evidence (offline provider fixture)');
      const doc = 'Section: Diagnosing Procedure\nModel: ZX138MF-5G\nKategori: TECHNICAL MANUAL\nDocument: Manual\nsource a\n\n---\n\nload b';
      const { d } = mockDeps([], { rerank: async () => ({ results: [{ index: 0, score: .2 }], source: 'google' }) });
      const r = await runWithDeps(d, () => rankAndSelect('terminal a b', [doc], [], false, false, 4, 0));
      t(r.evidence?.length === 1 && r.evidence[0].content === doc, 'internal Markdown divider does not make another document');
      t(r.evidence?.[0]?.section === 'Diagnosing Procedure' && r.evidence[0].source === 'TECHNICAL MANUAL', 'provenance survives ranking');
      t(r.evidence?.[0]?.evidence_role === 'procedure', 'true procedure has an explicit protected evidence role');
      t(r.rerankSource === 'google', 'provider source survives result');
      return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Keyword-only document provenance recovery');
     const text='Section: Pump weight\nModel: ZX200-5G\nKategori: WORKSHOP MANUAL\nPump weight: 310 kg';
     const q={select(){return q},contains(){return q},in(){return q},then(f){return Promise.resolve({data:[{id:7605,content:text,metadata:{Model:'ZX200-5G',Kategori:'WORKSHOP MANUAL'}}],error:null}).then(f)}};
     const {d}=b.mockDeps([], {supabase:{from:()=>q},rerank:async()=>({source:'google',results:[{index:0,score:.8}]})});
     const r=await b.runWithDeps(d,()=>b.rankAndSelect('pump weight',[text],[text],true,false,4,0));
     t(r.evidence?.[0]?.document_id===7605,'RPC without id recovers exact selected content through caller client');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Unknown minority evidence is never discarded');const {d}=b.mockDeps([]);
     await b.runWithDeps(d,async()=>{b.registerEvidence([{id:2045,content:'registered manual'}]);const docs=b.evidenceBlocks('registered manual\n\n---\n\nminority pump weight 310 kg');t(docs.some(d=>d.content.includes('minority pump weight 310 kg')),'partial provenance match must not remove unregistered source content');t(docs.length===1 && docs[0].document_id===null,'cannot invent source boundary or id for partially known legacy context')});
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Numeric pin score provenance');
     const first='Section: Pump\nPump pressure: 3.9 MPa';
     const minority='Section: Pump specs\nPump weight: 310 kg';
     const {d}=b.mockDeps([], {rerank:async()=>({source:'google',results:[{index:0,score:.8}]})});
     const r=await b.runWithDeps(d,()=>b.rankAndSelect('pump weight',[first,minority],[minority],true,false,4,0));
     const e=r.evidence?.find(e=>e.content===minority);
     t(e?.score===0 && !e.score_source && e.evidence_role==='numeric','unscored keyword pin never borrows top-1 score or provider');
     t(r.confidence==='medium','answer-critical unscored numeric pin prevents a false high-confidence result');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('No provenance laundering or downgrade');const {d}=b.mockDeps([]);
     await b.runWithDeps(d,async()=>{b.registerEvidence([{id:2045,content:'literal manual',metadata:{Model:'ZX138MF-5G'}}]);b.registerEvidence([{content:'literal manual'}]);t(b.evidenceFor('literal manual').document_id===2045,'keyword RPC without id cannot erase a known source id')});
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Selection and DB telemetry execute');
     const text='Section: Pump\nModel: ZX200-5G\nPump pressure 2 MPa';
     const row={id:18,content:text,metadata:{Model:'ZX200-5G'}};
     const q={select(){return q},in(){return q},contains(){return q},then(f){return Promise.resolve({data:[row]}).then(f)}};
     const {d}=b.mockDeps([],{requestId:'fixture-rid',supabase:{from:()=>q},rerank:async()=>({source:'google',results:[{index:0,score:.8}]})});
     await b.runWithDeps(d,()=>b.rankAndSelect('pump pressure',[text],[text],true,false,4,0));
     t(d.meta.stages?.some(e=>e.stage==='selection'&&e.document_count===1),'actual selection span reports source document count');
     t(d.meta.stages?.some(e=>e.stage==='db_search'),'id recovery exposes DB span');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Privacy-safe overlapping stage telemetry');
     t(typeof b.stage==='function','structured stage recorder exists'); if(!b.stage)return done();
     const {d}=b.mockDeps([], {requestId:'fixture-rid'});
     await b.runWithDeps(d,()=>Promise.all([b.stage('db_search',async()=>{await new Promise(r=>setTimeout(r,15))}),b.stage('rerank',async()=>{await new Promise(r=>setTimeout(r,15))},{provider:'google'})]));
     const es=d.meta.stages;
     t(es?.length===2 && es.every(e=>e.rid==='fixture-rid' && e.wall_ms>=0 && e.start_ms>=0),'request id and monotonic wall clocks');
     t(Math.abs(es[0].start_ms-es[1].start_ms)<10,'parallel work is represented as overlapping spans, not summed latency');
     t(!JSON.stringify(es).includes('contents') && es.every(e=>!e.query),'no chat contents in stage data');
     try{await b.runWithDeps(d,()=>b.stage('embed',async()=>{throw Error('private chat content')}))}catch{}
     t(d.meta.stages.at(-1).outcome==='error' && !JSON.stringify(d.meta.stages).includes('private chat'),'failure status without error message leakage');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Symptom provider score integrity');
     const content='Section: TROUBLESHOOTING E-13 - Engine speed drops\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nSymptom: Engine speed drops';
     const q={select(){return q},contains(){return q},filter(){return q},limit(){return q},then(f){return Promise.resolve({data:[{id:7000,content}],error:null}).then(f)}};
     let n=0;
     const {d}=b.mockDeps([], {supabase:{from:()=>q},rerank:async()=>++n===1?{source:'google',results:[{index:0,score:.2}]}:{source:'google',results:[{index:0,score:.25}]},generate:async()=>{throw Error('fixture verifier unavailable')}});
     b.resetSymptomIndex();
     const r=await b.runWithDeps(d,()=>b.findSymptomSections('ZX200-5G',['engine drops','mesin ngedrop'],'mesin ngedrop','mesin ngedrop'));
     t(r.length===0,'Google scores below HIGH must not pass when verifier fails');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Symptom snippet retains later symptom evidence');
     t(typeof b.symptomSnippet==='function','query-focused scoring window exists'); if(!b.symptomSnippet)return done();
     const c='Section: TROUBLESHOOTING - Engine\nModel: ZX200-5G\nKategori: TECHNICAL MANUAL\n'+'general safety boilerplate '.repeat(150)+'\nComplaint: engine speed drops during travel\nEvaluation: oil pressure low\nCause: pump load';
     const s=b.symptomSnippet(c,['engine speed drops during travel']);
     t(s.includes('engine speed drops during travel') && s.includes('Cause: pump load'),'late condition and cause participate in scoring');
     t(s.startsWith('Section:') && s.length<=1800,'title retained with bounded scoring snippet; original full evidence stays separate');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b=require('../helpers.cjs');
    module.exports=async()=>{
     const {t,done}=b.suite('Resolved question reaches scoring unchanged');
     let query;
     const resolvedQuestion=b.resolveQuestion('kabel power d diputus, tidak short, hasil ukur 49 Ω',[{role:'user',content:'Fuse No.4 terminal b short'}],'ZX138MF-5G');
     const {d}=b.mockDeps([],{resolvedQuestion,rerank:async q=>{query=q;return {source:'google',results:[{index:0,score:.2}]}}});
     await b.runWithDeps(d,()=>b.rerankDocs('fuse electrical troubleshooting',['manual'],1));
     t(query.includes(resolvedQuestion.text),'scoring preserves reported measurement, condition and literal raw input');
     return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const b = require('../helpers.cjs');
    module.exports = async () => {
      const { t, done } = b.suite('Immutable resolved question');
      t(typeof b.resolveQuestion === 'function', 'one request contract exists');
      if (!b.resolveQuestion) return done();
      const h = [{ role:'user', content:'Fuse No.4 terminal b short' }, { role:'assistant', content:'Standar 999 Ω, semua a satu busbar.' }];
      const r = b.resolveQuestion('kabel power d diputus, tidak short, hasil ukur 49 Ω',h,'ZX138MF-5G');
      t(r.text.includes('Fuse No.4') && r.text.includes('tidak short') && r.measurements.includes('49 Ω'), 'topic, new condition, literal measurement preserved');
      t(!r.text.includes('999') && !r.text.includes('busbar'), 'previous AI facts are never evidence');
      t(Object.isFrozen(r) && Object.isFrozen(r.userContext) && r.raw === 'kabel power d diputus, tidak short, hasil ukur 49 Ω', 'deep-frozen user literals');
      const fresh = b.resolveQuestion('berapa berat travel device',h,'ZX200-5G');
      t(fresh.userContext.length === 0 && !fresh.text.includes('Fuse'), 'new explicit component does not inherit old question');
      const newTopic = b.resolveQuestion('berapa berat travel device yang itu', h, 'ZX200-5G');
      t(!newTopic.text.includes('Fuse'), 'explicit new component does not inherit old fault even with colloquial pointer');
      const faultHistory = [{ role:'user', content:'kode 11006-2 artinya apa' }, { role:'assistant', content:'...' }];
      const battery = b.resolveQuestion('Kalau akinya ini pakai yang berapa ampere?', faultHistory, 'ZX200-5G');
      t(!battery.text.includes('11006-2') && /aki/i.test(battery.component ?? ''), 'explicit battery question does not inherit old fault code');
      const weightHistory = [{ role:'user', content:'travel device' }, { role:'assistant', content:'Bagian mana yang ingin dicek?' }];
      const weight = b.resolveQuestion('berapa beratnya', weightHistory, 'ZX200-5G');
      t(/travel device/i.test(weight.text) && /travel device/i.test(weight.component ?? ''), 'suffix -nya follow-up inherits prior component');
      const swing = b.resolveQuestion('Fungsi make up valve di swing', weightHistory, 'ZX200-5G');
      t(swing.assembly === 'swing' && !swing.userContext.length && /make up valve/i.test(swing.component), 'explicit swing assembly wins over unrelated travel history');
      const followup = b.resolveQuestion('mana gambarnya', [{ role: 'user', content: swing.raw }], 'ZX200-5G');
      t(followup.assembly === 'swing', 'image follow-up inherits the assembly from the technician’s previous topic');
      const switchAssembly = b.resolveQuestion('fungsi make up valve di swing yang tadi', [{ role:'user', content:'fungsi make up valve di travel' }], 'ZX200-5G');
      t(switchAssembly.assembly === 'swing' && !switchAssembly.userContext.length, 'same component name in a different assembly starts fresh');
      t(!b.resolveQuestion('bandingkan make up valve di swing dan travel', [], 'ZX200-5G').assembly, 'comparison keeps both assemblies in scope');
      return done();
    };
    return module.exports;
  })({ exports: null }),
  (module => {
    const { ringkasTanya } = require('../../server/observability');
    const { suite } = require('../helpers.cjs');
    module.exports = async () => {
      const { t, done } = suite('request log privacy');
      const personal = 'fixture private identity and private question';
      const summary = ringkasTanya(personal, 1);
      t(!summary.includes('private') && summary.includes(String(personal.length)), 'question summary records length, never question contents');
      t(summary.includes('[+foto]'), 'photo marker remains available for diagnostics');
      return done();
    };
    return module.exports;
  })({ exports: null }),
];

module.exports = async () => {
  let ok = true;
  for (const s of blok) ok = (await s()) && ok;
  return ok;
};
