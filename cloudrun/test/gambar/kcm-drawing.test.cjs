const { suite, resolveQuestion, intentCadangan, rpcTerms, selectFigures } = require('../helpers.cjs');

const candidates = [
  { fig_code: '60ZV34014J', kind: 'component', kategori: 'WORKSHOP MANUAL', title: 'Disassembly — Torque Converter Assembly — langkah 3: Remove bolt (4) connecting torque converter housing and transmission housing.', lex_rank: 2.06871,
    storage_path: 'kcm-60zv/shop-manual-dr-93206-00191/p0094_disassembly-torque-converter-assembly-langkah-3-re_b6b510ae.webp', keywords: ['workshop manual', 'shop manual', 'transmisi', 'transmission', 'torque converter', 'kopling'] },
  { fig_code: 'NB6-311', kind: 'exploded', kategori: 'PARTS CATALOG', title: 'TORQUE CONVERTER & TRANSMISSION — gambar urai (NB6-311, hal. 97)', lex_rank: 1.23763,
    storage_path: 'kcm-60zv/parts-catalog-93306-00261/p0134_torque-converter-transmission-gambar-urai-nb6-311_64f9c38b.webp', keywords: ['gambar urai', 'exploded view', 'parts catalog', 'katalog part', 'sparepart', 'part number', 'transmisi', 'transmission', 'torque converter', 'kopling', 'pompa', 'pump', 'valve', 'katup'] },
  { fig_code: 'NB6-321', kind: 'exploded', kategori: 'PARTS CATALOG', title: 'TORQUE CONVERTER — gambar urai (NB6-321, hal. 99)', lex_rank: 1.11794,
    storage_path: 'kcm-60zv/parts-catalog-93306-00261/p0136_torque-converter-gambar-urai-nb6-321-hal-99_d89a4ba2.webp', keywords: ['gambar urai', 'exploded view', 'parts catalog', 'katalog part', 'sparepart', 'part number', 'transmisi', 'transmission', 'torque converter', 'kopling'] },
];

module.exports = async () => {
  const { t, done } = suite('KCM 60ZV — gambar setelah pertanyaan paket overhaul');
  const model = 'KCM 60ZV';
  const history = [];
  for (const content of ['harga seal lift cylinder', 'harga seal tilt cylinder', 'torque converter berapa',
    'Part number torque converter assy atau paket overhaul']) {
    resolveQuestion(content, history, model);
    history.push({ role: 'user', content });
  }
  const { text } = resolveQuestion('ngga muncul gambarnya', history, model);
  const intent = intentCadangan(text);
  t(intent?.purpose === 'urai' && rpcTerms(intent).includes('torque converter'), 'Cari katalog, bukan prosedur bongkar');
  const first = intent && selectFigures(intent, candidates, model).figures[0];
  t(first?.kind === 'exploded' && ['NB6-321', 'NB6-311'].includes(first.figCode), 'Gambar urai torque converter');
  t(intentCadangan('gambar cara overhaul torque converter')?.purpose === 'bongkar', 'Prosedur overhaul tetap bongkar');
  const { mockDeps, runWithDeps, generateResponseStream, USAGE } = require('../helpers.cjs');
  const { d } = mockDeps([[{text:'Torque converter.', usageMetadata: USAGE, finishReason:'STOP'}]], {
    figures:{enabled:true,auto:true}, embed:async()=>[0.1],
    supabase:{rpc:async fn=>({data:fn==='match_manual_figures'?candidates.map(c=>({...c,id:c.fig_code})):[]}),from:()=>{const q={select:()=>q,contains:()=>q,or:()=>q,limit:async()=>({data:[]}),ilike:()=>q,eq:()=>q,in:()=>q,not:()=>q};return q;}},
    generate:async body=>({candidates:[{content:{parts:[{text:JSON.stringify(/OFFICIAL MANUAL FIGURE/.test(body.systemInstruction?.parts[0].text) ? {show:'explicit',purpose:'bongkar',component:'torque converter',system:'',partNumbers:[],optional:false} : {shouldSearch:false,searchType:'casual'})}]}}]})
  });
  await runWithDeps(d,()=>generateResponseStream(model,'Test',history.flatMap(m=>[m,{role:'assistant',content:'Parts Catalog'}]),'ngga muncul gambarnya',()=>{}));
  t(d.meta.figures?.[0]?.figCode==='NB6-321' && d.meta.figures.every(f=>f.kind==='exploded'), 'metadata final katalog walau klasifikasi salah');
  d.meta = {};
  await runWithDeps(d,()=>generateResponseStream(model,'Test',history.slice(0,-1),history.at(-1).content,()=>{}));
  t(d.meta.figures?.[0]?.figCode==='NB6-321', 'gambar katalog sejak pilihan assy meski data harga kosong');
  return done();
};
