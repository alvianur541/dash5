const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

module.exports = async function testVariantFigures() {
  const { outputFiles } = buildSync({ stdin: { resolveDir: __dirname, contents: `
    export { runWithDeps } from '../../src/deps';
    export { variantFigures } from '../../src/variant/figures';` },
    bundle: true, platform: 'node', format: 'cjs', write: false });
  const mod = { exports: {} };
  new Function('module', 'require', outputFiles[0].text)(mod, require);
  const { runWithDeps, variantFigures } = mod.exports;
  const folder = 'ZX138MF-5G', target = 'ZX110MF-5G';
  const sheet = (page_num, title) => ({ id: `sheet-${page_num}`, page_num, title, kind: 'sheet',
    kategori: 'Circuit Diagram', storage_path: `zx138mf-5g/circuit-diagram-ttdagf0-en-01/${page_num}.webp`,
    doc_name: 'Circuit Diagram ZX110MF-5G/130-5G/138MF-5G (TTDAGF0-EN-01)', width: 2400, height: 1600 });
  const hydraulic = sheet(13, 'Hydraulic Circuit Diagram (ZX110MF-5G, ZX138MF-5G) (lembar penuh)');
  const rows = [sheet(12, 'Hydraulic Circuit Diagram (ZX130-5G) (lembar penuh)'),
    sheet(1, 'Electrical Circuit Diagram (lembar penuh)'), hydraulic];
  const calls = [];
  const supabase = { rpc: async (name, params) => { calls.push({ name, params }); return { data: rows }; } };
  const ask = (question, options = {}, unit = target) => runWithDeps({ supabase, figures: { enabled: true }, meta: {}, ...options },
    () => variantFigures(folder, unit, question));
  const result = await ask('Kirim diagram hidrolik ZX110MF-5G');
  assert.deepEqual(result.map(f => f.pageNum), [13]);
  assert.equal(result[0].storagePath, hydraulic.storage_path);
  assert.equal(calls[0].name, 'match_manual_figures');
  assert.equal(calls[0].params.p_model, folder);
  const q = 'skema hidrolik';
  assert.deepEqual((await ask('Kirim diagram hidrolik ZX110MF-5G lembar 13')).map(f => f.pageNum), [13]);
  assert.deepEqual(await ask('diagram hidrolik ZX110MF-5G lembar 12'), []);
  const before = calls.length;
  for (const figures of [undefined, { enabled: false }, { enabled: true, unavailable: true }])
    assert.deepEqual(await ask(q, { figures }), []);
  for (const text of ['tekanan hidrolik', 'tanpa gambar diagram hidrolik', 'diagram hidrolik workshop manual'])
    assert.deepEqual(await ask(text), []);
  assert.equal(calls.length, before);
  assert.deepEqual((await ask('wiring diagram')).map(f => f.pageNum), [1]);
  assert.deepEqual((await ask(q, {}, 'ZX130-5G')).map(f => f.pageNum), [12]);
  assert.deepEqual((await ask('110MF skema hidrolik')).map(f => f.pageNum), [13]);
  for (const text of ['diagram hidrolik ZX130-5G', 'diagram', 'wiring starter', 'diagram hidrolik swing', 'gambar filter hidrolik'])
    assert.deepEqual(await ask(text), [], text);
  for (const row of [{ enabled: false }, { kind: 'tile' }, { kategori: 'PARTS CATALOG' },
    { storage_path: 'zx200-5g/other.webp' }, { title: 'Hydraulic Circuit Diagram ZX110-5G' },
    { title: 'Hydraulic Circuit Diagram ZX110MF-5A' }, { title: 'Hydraulic Circuit Diagram ZX110MFL-5G' },
    { title: 'Hydraulic Circuit Diagram', doc_name: 'Circuit Diagram ZX138MF-5G', caption: target }]) {
    rows.splice(0, rows.length, { ...hydraulic, ...row });
    assert.deepEqual(await ask(q), [], JSON.stringify(row));
  }
  rows.splice(0, rows.length, { ...hydraulic, kind: 'component', kategori: 'TECHNICAL MANUAL', title: 'Main Pump ZX110MF-5G' });
  assert.equal((await ask('gambar main pump')).length, 1);
  assert.deepEqual(await ask('gambar pilot pump'), []);
  for (const rpc of [async () => ({ data: rows, error: {} }), async () => { throw Error('offline'); }])
    assert.deepEqual(await ask('gambar main pump', { supabase: { rpc } }), []);
  console.log('variant figures OK');
  return true;
};
if (require.main === module) module.exports();
