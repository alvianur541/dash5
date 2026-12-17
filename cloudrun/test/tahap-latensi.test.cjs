const { ringkasTahap, suite } = require('./helpers.cjs');

// Audit latensi 17 Des 2026: usage_logs hanya punya ttft_ms dan total_ms.
// Minggu 7 dan 14 Des p50 huruf pertama naik ke 6,5-6,8 dtk (akhir Nov 4,4 dtk)
// dan p95 ke 25 dtk, tapi tahap mana yang lambat tidak bisa dilihat dari Supabase.
const ev = (stage, start_ms, wall_ms, extra = {}) => ({ rid: 'r', stage, start_ms, wall_ms, outcome: 'ok', ...extra });

module.exports = async function () {
  const { t, done } = suite('ringkasan tahap latensi untuk usage_logs');

  t(ringkasTahap(undefined).length === 0 && ringkasTahap([]).length === 0, 'tanpa tahap → tanpa tag');

  const tahap = ringkasTahap([
    ev('request', 0, 9000), ev('resolve', 5, 20), ev('intent', 30, 800),
    ev('embed', 840, 300), ev('db_search', 850, 700), ev('db_search', 1200, 900), // paralel, tumpang tindih
    ev('rerank', 2200, 950), ev('figures', 900, 4000),
    ev('stream', 3300, 5600, { model: 'gemini-3.8-flash' }), ev('stream', 10800, 2000, { model: 'gemini-3.7-flash' }),
    ev('generate', 30, 790),
  ]);
  t(tahap.includes('t:intent:800') && tahap.includes('t:rerank:950'), 'tahap tunggal dicatat apa adanya');
  t(tahap.includes('t:db_search:1250'), 'tahap paralel dicatat sebagai rentang mulai paling awal sampai selesai paling akhir, bukan dijumlah');
  t(tahap.includes('t:pre_model:3300'), 'pre_model = mulai stream jawaban pertama');
  t(tahap.includes('t:stream_calls:2'), 'hedge / fallback terlihat dari jumlah panggilan stream');
  t(!tahap.some(x => x.startsWith('t:request') || x.startsWith('t:generate')), 'tahap pembungkus (request, generate) tidak dicatat dua kali');
  t(tahap.every(x => /^t:[a-z_]+:\d+$/.test(x)), 'format tag rapi untuk dihitung di SQL');

  return done();
};
