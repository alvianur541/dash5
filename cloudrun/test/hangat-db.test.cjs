const { hangatkanDb, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('Pemanasan database di awal permintaan');
  const rpc = [];
  const supabase = { rpc: async (fn, a) => { rpc.push({ fn, a }); return { data: [], error: null }; } };
  const { d } = mockDeps([[]], { supabase, embed: async () => new Array(3072).fill(0.01) });
  const now = Date.now;
  let clock = now();
  try {
    Date.now = () => clock;
    const warm = model => runWithDeps(d, () => hangatkanDb(model));
    for (let i = 0; i < 10; i++) warm('TEST-UNIT-A');
    await new Promise(setImmediate);
    t(rpc.length === 1 && rpc[0].fn === 'match_documents' && rpc[0].a.match_count === 1 && rpc[0].a.filter.Model === 'TEST-UNIT-A',
      'sepuluh permintaan berdekatan memicu satu pencarian pemanasan untuk unit tersebut');
    clock += 29_999;
    warm('TEST-UNIT-A');
    warm('TEST-UNIT-B');
    await new Promise(setImmediate);
    t(rpc.length === 2 && rpc[1].a.filter.Model === 'TEST-UNIT-B', 'unit lain bisa langsung melakukan pemanasan');
    clock++;
    warm('TEST-UNIT-A');
    await new Promise(setImmediate);
    t(rpc.length === 3 && rpc[2].a.filter.Model === 'TEST-UNIT-A', 'unit pertama bisa dipanaskan lagi setelah 30 detik');
  } finally {
    Date.now = now;
  }
  const { d: d2 } = mockDeps([[]], { supabase, embed: async () => { throw new Error('quota'); } });
  let lempar = false;
  try { await runWithDeps(d2, async () => { hangatkanDb('UJI-HANGAT'); await new Promise(r => setTimeout(r, 20)); }); } catch { lempar = true; }
  t(!lempar && rpc.length === 3, 'embedding gagal → pemanasan dilewati diam-diam, permintaan tidak terganggu');
  const { d: d3 } = mockDeps([[]], { supabase: null });
  t(runWithDeps(d3, () => hangatkanDb('ZX200-5G')) === undefined, 'tanpa Supabase → tidak melakukan apa-apa');
  return done();
};
