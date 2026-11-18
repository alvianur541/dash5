const { hangatkanDb, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('Pemanasan database di awal permintaan');
  const rpc = [];
  const supabase = { rpc: async (fn, a) => { rpc.push({ fn, a }); return { data: [], error: null }; } };
  const { d } = mockDeps([[]], { supabase, embed: async () => new Array(3072).fill(0.01) });
  await runWithDeps(d, async () => { hangatkanDb('ZW140'); await new Promise(r => setTimeout(r, 20)); });
  t(rpc.length === 1 && rpc[0].fn === 'match_documents' && rpc[0].a.match_count === 1 && rpc[0].a.filter.Model === 'ZW140',
    'satu kueri vektor kecil (1 baris) untuk unit yang ditanya — membangunkan DB & koneksi selagi intent berjalan', JSON.stringify(rpc.map(r => r.fn)));
  const { d: d2 } = mockDeps([[]], { supabase, embed: async () => { throw new Error('quota'); } });
  let lempar = false;
  try { await runWithDeps(d2, async () => { hangatkanDb('UJI-HANGAT'); await new Promise(r => setTimeout(r, 20)); }); } catch { lempar = true; }
  t(!lempar && rpc.length === 1, 'embedding gagal → pemanasan dilewati diam-diam, permintaan tidak terganggu');
  const { d: d3 } = mockDeps([[]], { supabase: null });
  t(runWithDeps(d3, () => hangatkanDb('ZX200-5G')) === undefined, 'tanpa Supabase → tidak melakukan apa-apa');
  return done();
};
