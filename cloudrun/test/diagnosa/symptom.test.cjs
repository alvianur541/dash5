const { bacaPertanyaan, gejalaUntuk, kueriGejala, findSymptomSections, isSymptomQuery, resetSymptomIndex, wantsNumeric, generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');

const E10 = 'Section: TROUBLESHOOTING E-10 - When traveling or operating front attachment\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nSymptom: When traveling or operating front attachment with engine running at slow idle, engine hunts.';
const NGEDROP = 'Section: TROUBLESHOOTING HIDROLIK - Semua Gerakan Lemah / Tenaga Turun / Engine Ngedrop\nModel: ZX200-5G\nKategori: Circuit Diagram\nGejala: seluruh gerakan terasa lemah, engine ngedrop saat beban.';
const INDEKS = 'Section: TROUBLESHOOTING B - SYMPTOM INDEX (E, A, F, S, T, Blade, Boom Swing)\nModel: ZX200-5G\nKategori: TECHNICAL MANUAL\nE-1 Starter does not rotate. E-2 Engine does not start.';
const KORELASI = 'Section: TROUBLESHOOTING B - CORRELATION TABLE Engine & Actuator (E-10 to A-7)\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nTrouble Symptom E-13 E-14';
const HST_WARN = 'Section: TROUBLESHOOTING C - MALFUNCTION OF HST WARNING INDICATOR\nModel: ZW140\nKategori: TROUBLESHOOTING\nAlthough HST is not abnormal, indicator lights. Check if voltage at terminal #1 of HST warning relay (CR10) is 24V.';

function fakeSupabase(rows, calls = []) {
  const q = {
    select() { return q; },
    contains(col, v) { calls.push(['contains', col, v]); return q; },
    filter(col, op, v) { calls.push(['filter', col, op, v]); return q; },
    ilike() { return q; },
    or() { return q; },
    limit() { return q; },
    then(resolve) { return Promise.resolve({ data: rows.map(content => ({ content })), error: null }).then(resolve); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

function rankerBy(scores, seen = []) {
  return async (query, docs, topN) => {
    seen.push(query);
    const results = docs.map((d, index) => ({ index, score: Object.entries(scores).find(([k]) => d.includes(k))?.[1] ?? 0.01 }))
      .sort((a, b) => b.score - a.score).slice(0, topN);
    return { results, source: 'google' };
  };
}

const INTENT = JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'HST warning indicator buzzer 2nd speed' });
function judge(answer, log = []) {
  return async body => {
    const sys = body.systemInstruction?.parts?.[0]?.text ?? '';
    if (!sys.includes('troubleshooting sections')) return { candidates: [{ content: { parts: [{ text: INTENT }] } }] };
    log.push(body.contents[0].parts[0].text);
    if (answer instanceof Error) throw answer;
    return { candidates: [{ content: { parts: [{ text: answer }] } }] };
  };
}

const run = (d, ...args) => runWithDeps(d, () => findSymptomSections(...args));

module.exports = async function () {
  const { t, done } = suite('simtom: keluhan → kandidat reranker (2 bahasa) → diverifikasi model kecil');

  t(isSymptomQuery('jika handle travel digerakkan mesin langsung ngedrop'), '"mesin langsung ngedrop" = keluhan');
  t(isSymptomQuery('muncul transmisi warning dan buzzer'), '"warning dan buzzer" = keluhan');
  t(isSymptomQuery('unit tidak bisa swing') && isSymptomQuery('Saat mundur lemah'), '"tidak bisa swing", "mundur lemah" = keluhan');
  t(isSymptomQuery('engine speed drops stalls when traveling'), 'kueri Inggris "speed drops" juga dikenali');
  t(!isSymptomQuery('berat swing motor') && !isSymptomQuery('harga oli hidrolik drum') && !isSymptomQuery('coba jelaskan fungsi dari regenerative valve'),
    'cek berat / harga / fungsi bukan keluhan');

  {
    const { d } = mockDeps([[]], { supabase: fakeSupabase([E10]), generate: judge('[1]'),
      rerank: async q => { if (q === 'engine hunts') throw new Error('timeout'); return { source: 'google', results: [{ index: 0, score: 0.9 }] }; } });
    const found = await run(d, 'ZX200-5G', ['engine hunts', 'mesin ngedrop'], 'mesin ngedrop', 'mesin ngedrop');
    t(found[0] === E10, 'satu kueri simtom gagal, kandidat dari kueri lain tetap diverifikasi');
  }
  t(!wantsNumeric('engine speed drops when traveling'), '"engine speed drops" tidak memesan slot tabel angka');
  t(wantsNumeric('swing motor weight') && wantsNumeric('engine speed standard'), 'pertanyaan berat / standar tetap memesan slot angka');

  {
    resetSymptomIndex();
    const calls = [], seen = [], asked = [];
    const { d } = mockDeps([[]], {
      supabase: fakeSupabase([E10, NGEDROP, KORELASI, INDEKS], calls),
      rerank: rankerBy({ 'E-10': 0.41, 'Engine Ngedrop': 0.18 }, seen),
      audience: 'technician',
      generate: judge('[2]', asked),
    });
    const r = await run(d, 'ZX200-5G', ['engine speed drops when traveling', 'Rpm engine drop saat handle travel digerakkn'], 'Rpm engine drop saat handle travel digerakkn', 'Rpm engine drop');
    t(r.length === 1 && r[0] === NGEDROP, 'skor rendah (0,18) tapi dipilih verifikator → "Engine Ngedrop" disisipkan');
    t(seen.length === 2 && seen.includes('Rpm engine drop saat handle travel digerakkn'), 'kandidat dicari dengan kalimat Inggris DAN kalimat asli teknisi');
    let schema;
    d.generate = body => {
      schema = body.generationConfig.responseSchema;
      return judge('[[2],[1]]')(body);
    };
    const nested = await run(d, 'ZX200-5G', ['engine speed drops when traveling'], 'Rpm engine drop', 'Rpm engine drop');
    t(schema?.type === 'ARRAY' && schema.items.type === 'INTEGER' && +schema.maxItems === 2, 'batasi output verifikasi ke indeks numerik');
    t(nested[0] === NGEDROP && nested[1] === E10, 'verifikator: pertahankan kedua indeks dalam array tunggal bersarang');
    t(asked[0]?.includes('Engine Ngedrop') && !asked[0]?.includes('CORRELATION') && !asked[0]?.includes('SYMPTOM INDEX'), 'verifikator melihat judul kandidat; tabel korelasi & daftar gejala tidak ikut');
    t(calls.some(c => c[0] === 'filter' && c[2] === 'imatch' && c[3].startsWith('^Section: (TROUBLESHOOT')), 'indeks diambil lewat regex judul Section');
    t(calls.some(c => c[0] === 'contains' && c[2].Model === 'ZX200-5G'), 'indeks difilter per unit');
    const re = new RegExp(calls.find(c => c[0] === 'filter' && c[2] === 'imatch')[3], 'i');
    t(['Section: AIR CONDITIONER - BLOWER MOTOR DOES NOT ROTATE', 'Section: AIR CONDITIONER - BLOWER MOTOR NOT ROTATING', 'Section: AIR CONDITIONER - FAULTY COOLING DIAGNOSIS (1-3)', 'Section: AIR CONDITIONER - COMPRESSOR CLUTCH NOT ON', 'Section: TROUBLESHOOTING B - S-1 Swing is slow or unmoving.'].every(s => re.test(s)), 'section AC bergejala (ZX48U/ZX65USB/ZX200) ikut indeks');
    t(!re.test('Section: AIR CONDITIONER - REFRIGERANT CHARGING PROCEDURE (Part 1)') && !re.test('Section: AIR CONDITIONER - COMPONENT NAMES, ELECTRICAL CIRCUIT COMPONENTS'), 'prosedur isi freon & daftar komponen AC bukan gejala');
    await run(d, 'ZX200-5G', ['engine drops'], 'mesin ngedrop', 'mesin ngedrop');
    t(calls.filter(c => c[0] === 'filter').length === 1, 'indeks di-cache, database tidak dibaca ulang');
  }

  {
    resetSymptomIndex();
    const { d } = mockDeps([[]], { supabase: fakeSupabase([HST_WARN]), rerank: rankerBy({ 'HST WARNING': 0.9 }), generate: judge('[]') });
    const r = await run(d, 'ZW140', ['tire flat'], 'ban bocor', 'ban bocor');
    t(r.length === 0, 'verifikator bilang tidak ada yang cocok → tidak disisipkan walau skor 0,90');
  }

  {
    resetSymptomIndex();
    const { d } = mockDeps([[]], { supabase: fakeSupabase([E10, NGEDROP]), rerank: rankerBy({ 'Engine Ngedrop': 0.62, 'E-10': 0.18 }), generate: judge(new Error('429')) });
    const r = await run(d, 'ZX200-5G', ['engine drops'], 'mesin ngedrop', 'mesin ngedrop');
    t(r.length === 1 && r[0] === NGEDROP, 'verifikator gagal → hanya skor di atas ambang HIGH (0,62 masuk, 0,18 tidak)');
  }

  {
    resetSymptomIndex();
    const seen = [];
    const { d } = mockDeps([[]], { supabase: fakeSupabase([HST_WARN]), rerank: rankerBy({}, seen) });
    const r = await run(d, 'ZW140', ['reverse solenoid resistance'], 'berapa resistansi solenoid', 'berapa resistansi solenoid');
    t(r.length === 0 && seen.length === 0, 'pertanyaan nilai (bukan keluhan) tidak memanggil reranker');
  }

  {
    resetSymptomIndex();
    const { d } = mockDeps([[]], { supabase: fakeSupabase([HST_WARN]), rerank: async () => ({ results: [], error: 'Rerank timeout (8s)' }) });
    const r = await run(d, 'ZW140', ['warning'], 'warning nyala', 'warning nyala');
    t(Array.isArray(r) && r.length === 0, 'reranker gagal → tanpa sisipan, jawaban tetap jalan');
  }

  {
    resetSymptomIndex();
    const seen = [], asked = [];
    let body = null;
    const { d } = mockDeps([[{ text: 'Oke.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: fakeSupabase([HST_WARN]),
      rerank: rankerBy({ 'HST WARNING': 0.22 }, seen),
      generate: judge('[1]', asked),
    });
    const stream = d.stream;
    d.stream = (b, m, cb, o) => { body = b; return stream(b, m, cb, o); };
    const history = [
      { role: 'user', content: 'Unit saat jalan di atas 13km/j akan muncul transmisi warning dan buzzer' },
      { role: 'assistant', content: 'Apakah warning tersebut muncul saat tuas di posisi Gigi 2?' },
    ];
    await runWithDeps(d, () => generateResponseStream('ZW140', 'Achmad', history, 'Iya di gigi2', () => {}));
    const sent = body.contents[body.contents.length - 1].parts[0].text;
    t(seen.some(q => q.includes('transmisi warning')) && asked[0]?.includes('transmisi warning'), 'balasan pendek dicari & dinilai bersama keluhan sebelumnya');
    t(sent.includes('MALFUNCTION OF HST WARNING INDICATOR') && sent.includes('[SIMTOM MANUAL PALING MIRIP'), 'section HST WARNING INDICATOR + label simtom sampai ke model');
    t(body.generationConfig.maxOutputTokens >= 4096 + 4096, 'lanjutan dari keluhan → diperlakukan sebagai diagnosa');
  }

  {
    resetSymptomIndex();
    const { d: staff } = mockDeps([[]], { supabase: fakeSupabase([NGEDROP]), rerank: rankerBy({ 'Engine Ngedrop': 0.9 }), generate: judge('[1]') });
    const { d: restricted } = mockDeps([[]], { supabase: fakeSupabase([]), rerank: rankerBy({ 'Engine Ngedrop': 0.9 }), generate: judge('[1]') });
    await run(staff, 'ZX200-5G', ['engine drops'], 'mesin ngedrop', 'mesin ngedrop');
    const r = await run(restricted, 'ZX200-5G', ['engine drops'], 'mesin ngedrop', 'mesin ngedrop');
    t(r.length === 0, 'a different JWT client cannot reuse documents cached by staff');
  }

  t(kueriGejala('Rpm ngedrop saat handle travelnya digerakkan') === 'rpm speed drops lever travel operating' || /speed drops.*lever travel/.test(kueriGejala('Rpm ngedrop saat handle travelnya digerakkan')), 'keluhan bengkel diterjemahkan ke istilah manual', kueriGejala('Rpm ngedrop saat handle travelnya digerakkan'));
  t(!/\bha\b/.test(kueriGejala('hanya lambat')), 'kata "hanya" tidak terpotong');

  const jalan = async (pesan, balasan, need, history = [], pilih = '[1]') => {
    const urutan = [];
    let lepas;
    const tahan = new Promise(r => { lepas = r; });
    const { d } = mockDeps([], { supabase: fakeSupabase([E10, NGEDROP]), audience: 'technician', rerank: async (q, docs, n) => { urutan.push('nilai'); lepas(); return rankerBy({ 'Semua Gerakan': 0.9 })(q, docs, n); } });
    d.generate = async body => {
      const sys = body.systemInstruction?.parts?.[0]?.text ?? '';
      if (sys.includes('troubleshooting sections')) { urutan.push('pilih'); return { candidates: [{ content: { parts: [{ text: typeof pilih === 'function' ? pilih(urutan) : pilih }] } }] }; }
      urutan.push('baca');
      if (need === 'complaint' && !history.length) await tahan;
      return { candidates: [{ content: { parts: [{ text: JSON.stringify({ question: balasan, searchType: 'technical', need, optimizedQuery: 'engine speed drops', asks: [] }) }] } }] };
    };
    const hasil = await runWithDeps(d, async () => { await bacaPertanyaan(pesan, history, 'ZX200-5G'); const awal = !!d.gejalaAwal; return { awal, isi: await gejalaUntuk('ZX200-5G', ['engine speed drops', balasan], balasan, pesan) }; });
    return { ...hasil, urutan };
  };
  const cepat = await jalan('mesin ngedrop pas digerakkan semua', 'mesin ngedrop saat digerakkan semua', 'complaint');
  t(cepat.awal && cepat.isi[0]?.includes('Semua Gerakan') && cepat.urutan.filter(u => u === 'pilih').length === 1, 'tabel gejala dicari bersamaan dengan membaca pertanyaan, hanya sekali', cepat.urutan.join());
  t(!(await jalan('mesin ngedrop', 'travel motor kiri lemah sesudah ganti pompa', 'complaint', [{ role: 'user', content: 'travel motor kiri' }, { role: 'assistant', content: 'Cek pompa.' }])).awal, 'maksud pesan ternyata lain dari kalimatnya → hasil awal dibuang');
  t(!(await jalan('mesin ngedrop pas digerakkan semua', 'mesin ngedrop pas digerakkan semua', 'explain')).awal, 'bukan keluhan → hasil awal dibuang');
  const cadangan = await jalan('mesin ngedrop pas digerakkan semua', 'mesin ngedrop pas digerakkan semua', 'complaint', [], u => u.filter(x => x === 'pilih').length === 1 ? '[]' : '[2]');
  t(cadangan.isi.length === 1 && cadangan.urutan.filter(u => u === 'pilih').length === 3, 'hasil awal kosong → dipilih lagi dari judul tabel', cadangan.urutan.join());
  const ulang = await jalan('mesin ngedrop pas digerakkan semua', 'mesin ngedrop pas digerakkan semua', 'complaint', [], (() => { let n = 0; return () => (n++ ? (n === 2 ? '[1]' : '[]') : '[]'); })());
  t(ulang.isi.length === 1, 'judul tabel juga tidak cocok → memakai pencarian biasa', ulang.urutan.join());

  return done();
};
