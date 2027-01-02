const { generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('model uji: hanya permintaan bertanda yang memakai model uji, cadangan tetap rantai biasa');
  const jalan = async (modelUji, script) => {
    const dipakai = [];
    const { d } = mockDeps(script, { modelUji });
    const stream = d.stream;
    d.stream = (body, model, cb, opts) => { dipakai.push(model); return stream(body, model, cb, opts); };
    const hasil = await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Alvianur', [], 'halo', () => {}));
    return { dipakai, hasil, meta: d.meta };
  };
  const OK = [{ text: 'Halo, ada yang bisa dicek?', usageMetadata: USAGE, live: true, finishReason: 'STOP' }];

  const biasa = await jalan(null, [OK]);
  const uji = await jalan('gemini-4-hydrogen', [OK]);
  t(biasa.dipakai[0] !== 'gemini-4-hydrogen' && biasa.meta.modelUsed !== 'gemini-4-hydrogen', 'tanpa tanda uji → model produksi');
  t(uji.dipakai[0] === 'gemini-4-hydrogen' && uji.meta.modelUsed === 'gemini-4-hydrogen' && uji.hasil.includes('Halo'), 'bertanda uji → model uji menjawab dan tercatat');

  const gagal = await jalan('gemini-4-hydrogen', [[{ error: 'Upstream 404 NOT_FOUND', code: 404 }], OK]);
  t(gagal.dipakai[0] === 'gemini-4-hydrogen' && gagal.dipakai.at(-1) === biasa.dipakai[0] && gagal.hasil.includes('Halo')
    && gagal.meta.modelUsed === biasa.dipakai[0], 'model uji gagal → jatuh ke model produksi, teknisi tetap dapat jawaban');
  const { execFileSync } = require('node:child_process');
  const urlUntuk = (model, lokasi = '') => execFileSync(process.execPath, ['-e', `process.env.VERTEX_API_KEY='k';process.env.GOOGLE_CLOUD_PROJECT='p';process.env.GEMINI4_LOCATION='${lokasi}';require('./server/upstream').resolveUpstream('${model}',{stream:true}).then(r=>console.log(r.url))`], { cwd: require('node:path').join(__dirname, '../..'), encoding: 'utf8' });
  const us = urlUntuk('gemini-4-hydrogen');
  t(us.startsWith('https://aiplatform.us.rep.googleapis.com/v1/projects/p/locations/us/') && us.includes('gemini-4-hydrogen:streamGenerateContent?alt=sse'), 'Gemini 4 bawaan lewat endpoint multi-region us (global 429 untuk project kecil)', us);
  t(urlUntuk('gemini-4-hydrogen', 'eu').startsWith('https://aiplatform.eu.rep.googleapis.com/v1/projects/p/locations/eu/'), 'GEMINI4_LOCATION=eu → endpoint eu');
  t(urlUntuk('gemini-4-hydrogen', 'global').includes('//aiplatform.googleapis.com/v1beta1/projects/p/locations/global/'), 'GEMINI4_LOCATION=global → endpoint global');
  t(urlUntuk('gemini-3.8-flash').includes('//aiplatform.googleapis.com/v1beta1/projects/p/locations/global/'), 'Gemini 3.x tetap lewat endpoint global');
  t(urlUntuk('gemini-helium').includes('//aiplatform.googleapis.com/v1beta1/projects/p/locations/global/'), 'model bernama (gemini-helium) di Vertex lewat endpoint global, bukan regional');
  const lewatKunci = (env, provider = '') => execFileSync(process.execPath, ['-e', `process.env.GOOGLE_CLOUD_PROJECT='p';${env}require('./server/upstream').resolveUpstream('gemini-helium',{stream:true${provider}}).then(r=>console.log(JSON.stringify({url:r.url,k:r.headers['x-goog-api-key']||'',a:r.headers.Authorization?1:0,p:r.provider||'vertex',info:require('./server/upstream').providerInfo()})))`], { cwd: require('node:path').join(__dirname, '../..'), encoding: 'utf8' });
  const ak = JSON.parse(lewatKunci("process.env.VERTEX_API_KEY='v';process.env.GEMINI_PROVIDER='apikey';process.env.GEMINI_API_KEY='g';"));
  t(ak.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:streamGenerateContent?alt=sse' && ak.k === 'g' && ak.a === 0 && ak.p === 'apikey' && ak.info.aktif === 'apikey', 'GEMINI_PROVIDER=apikey → Gemini API dgn kunci Gemini (bukan kunci Vertex)', ak);
  const paksaVertex = JSON.parse(lewatKunci("process.env.VERTEX_API_KEY='v';process.env.GEMINI_PROVIDER='apikey';process.env.GEMINI_API_KEY='g';", ",provider:'vertex'"));
  t(paksaVertex.url.includes('aiplatform.googleapis.com') && paksaVertex.k === 'v', 'cadangan provider vertex tetap memakai Vertex', paksaVertex);
  const tanpaKunci = JSON.parse(lewatKunci("process.env.VERTEX_API_KEY='v';process.env.GEMINI_PROVIDER='apikey';"));
  t(tanpaKunci.url.includes('aiplatform.googleapis.com') && tanpaKunci.info.aktif === 'vertex' && tanpaKunci.info.diminta === 'apikey' && tanpaKunci.info.kunci === 'tidak', 'apikey tanpa GEMINI_API_KEY → tetap Vertex', tanpaKunci);
  const cadangan = execFileSync(process.execPath, ['-e', `process.env.GOOGLE_CLOUD_PROJECT='p';process.env.VERTEX_API_KEY='v';process.env.GEMINI_PROVIDER='apikey';process.env.GEMINI_API_KEY='g';console.warn=()=>{};const u=[];globalThis.fetch=async a=>{u.push(a.split('/')[2]);return new Response('{}',{status:a.includes('generativelanguage')?402:200});};require('./server/upstream').vertexFetch('gemini-3.8-flash',{contents:[]},{stream:false,label:'uji'}).then(r=>console.log(r.status+' '+u.join(',')))`], { cwd: require('node:path').join(__dirname, '../..'), encoding: 'utf8' }).trim();
  t(cadangan === '200 generativelanguage.googleapis.com,aiplatform.googleapis.com', 'kunci Gemini API ditolak (402 saldo habis) → permintaan yang sama diulang lewat Vertex', cadangan);
  const bawaan = JSON.parse(lewatKunci("process.env.VERTEX_API_KEY='v';process.env.GEMINI_API_KEY='g';"));
  t(bawaan.url.includes('aiplatform.googleapis.com') && bawaan.info.aktif === 'vertex', 'tanpa GEMINI_PROVIDER → Vertex (bawaan) walau kunci ada', bawaan);
  return done();
};
