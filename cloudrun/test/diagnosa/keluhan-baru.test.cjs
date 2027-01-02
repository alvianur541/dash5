const { resolveQuestion, isPartsQuery, findCheckAdjustment, generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');

const H = (...u) => u.flatMap((c, i) => [{ id: `u${i}`, role: 'user', content: c, timestamp: i * 2 }, { id: `a${i}`, role: 'assistant', content: 'ok', timestamp: i * 2 + 1 }]);

function caSupabase(rows, calls = []) {
  const q = {
    select() { return q; },
    contains(col, v) { calls.push(['contains', col, v]); return q; },
    filter() { return q; },
    ilike() { return q; },
    or(v) { calls.push(['or', v]); return q; },
    limit() { return q; },
    then(resolve) { return Promise.resolve({ data: rows.map((row, id) => typeof row === 'string' ? { id: id + 1, content: row } : row), error: null }).then(resolve); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('keluhan baru sesudah tanya harga + C&A KCM 60ZV');

  const swing = resolveQuestion('unit tidak mau swing', H('cek harga bucket'), 'ZX200-5G');
  t(!isPartsQuery(swing.text) && !/harga|bucket/i.test(swing.text), 'kasus nyata 13 Nov: "cek harga bucket" → "unit tidak mau swing" dicari sebagai keluhan');

  const campur = resolveQuestion('travel kiri lambat', H('pressure pompa 1 normal', 'harga seal kit center joint'), 'ZX200-5G');
  t(campur.text.includes('pressure pompa 1 normal') && !/harga/i.test(campur.text), 'konteks teknis sebelumnya tetap ikut, hanya tanya harga yang dilepas');

  const overheat = resolveQuestion('ZX200-5G faces overheat trouble. What should we do?',
    H('Please let me know the general specification of ZX200-5G.', 'Please also let me know the maintenance interval of filter and lubricant.'), 'ZX200-5G');
  t(overheat.text === overheat.raw && !/interval|filter/i.test(overheat.text),
    'kasus nyata 24 Nov: keluhan overheat sesudah tanya interval filter tidak menempel ke pertanyaan lama');
  const overheatId = resolveQuestion('unit overheat', H('berapa interval ganti oli mesin?'), 'ZX200-5G');
  t(overheatId.text === 'unit overheat', 'keluhan baru sesudah pertanyaan lain (bahasa Indonesia) berdiri sendiri');
  const lanjutKeluhan = resolveQuestion('masih overheat', H('unit overheat'), 'ZX200-5G');
  t(lanjutKeluhan.text.includes('unit overheat'), 'lanjutan keluhan yang sama tetap membawa keluhan awal');
  const sambungKomponen = resolveQuestion('swing lambat', H('berapa tekanan relief swing?'), 'ZX200-5G');
  t(sambungKomponen.text.includes('relief swing'), 'keluhan yang menyebut komponen pertanyaan lalu tetap tergabung');

  const susulan = resolveQuestion('yang kanan berapa', H('harga filter udara luar'), 'ZX48U-5A');
  t(isPartsQuery(susulan.text), 'lanjutan tanya harga (bukan keluhan) tetap mewarisi niat harga');

  const hargaKeluhan = resolveQuestion('harga pompa yang bocor', H('cek harga bucket'), 'ZX200-5G');
  t(isPartsQuery(hargaKeluhan.text), 'pesan yang sendirinya minta harga tetap jalur parts');
  t(!resolveQuestion('fungsi relay', H('unit tidak bisa start'), 'ZX200-5G').changedOperation,
    'tanya fungsi di tengah keluhan tidak menghapus riwayat obrolan');
  t(!resolveQuestion('fungsi relay', H('cek kabel ke panel'), 'ZX200-5G').changedOperation,
    'riwayat tanpa komponen bernama tidak dihapus saat tanya fungsi');
  t(resolveQuestion('fungsi swing motor', H('harga bucket'), 'ZX200-5G').changedOperation,
    'tanya fungsi komponen lain sesudah topik komponen berbeda tetap memulai topik baru');

  const seatSpec = 'Carikan spek keyinggian valve engine buat pasang seatny';
  const depression = 'Mesin 6BG1: Valve depression — langkah 1: Install the valve to the cylinder head';
  const seating = 'Mesin 6BG1: Valve seat insert installation — langkah 1: Carefully place the attachment';
  const glass = 'Dimensions of Cab Glass · WDAA-03-01-002';
  const shaft = 'Mesin 6BG1: Crankshaft — langkah 1: Use a micrometer to measure the crankshaft journal';
  const runout = 'Mesin 6BG1: Crankshaft — langkah 3: Read the dial indicator (TIR)';
  const candidates = [depression, seating, glass, shaft, 'Mesin 6BG1: Injection timing — langkah 2: Turn the crankshaft pulley', 'CAB (2) — gambar urai']
    .map((title, i) => ({ id: String(i), storage_path: title, title, kind: 'component', kategori: i === 2 ? 'WORKSHOP MANUAL' : i === 5 ? 'PARTS CATALOG' : 'ENGINE MANUAL',
      keywords: ['crankshaft', 'valve depression', 'valve seat insert installation', 'cab glass'], part_numbers: [], lex_rank: 1, cos_sim: 0.95 }));
  const head = 'ENGINE INSPECTION - CYLINDER HEAD (Valve Guide, Valve Seat, Depression)';
  for (const [history, request, heading, titles] of [
    [[], seatSpec, head, [depression, seating]],
    [[seatSpec], 'Kirim gambarny', head, [depression, seating]],
    [[seatSpec, 'Kirim gambarny'], 'Cek lagi', head, [depression, seating]],
    [[seatSpec, 'Kirim gambarny', 'cek lagi', 'mana gambarnya', 'coba periksa ulang'], 'mana gambarnya', head, [depression, seating]],
    [[], 'gambar valve seat cylinder head', head, [depression, seating]],
    [['gambar valve seat cylinder head'], 'coba periksa ulang', head, [depression, seating]],
    [['Dimensi kaca bagian kabin coba carikan'], 'Coba cari gambar ny ada itu dworkshop kanual', 'CAB GLASS - DIMENSIONS', [glass]],
    [[], 'kirimkan gambar penegecekan crankshaft', 'ENGINE INSPECTION - CRANKSHAFT (Journal', [shaft]],
    [[], 'gambar cek run-out crankshaft', 'ENGINE INSPECTION - CRANKSHAFT (Journal', [runout]],
    [[], 'gambar ukuran kaca kabin belakang', 'CAB GLASS - DIMENSIONS', []],
  ]) {
    const metadata = { Model: 'ZX200-5G', Kategori: heading.startsWith('CAB') ? 'WORKSHOP MANUAL' : 'ENGINE MANUAL' };
    const headings = heading.includes('CRANKSHAFT') ? [heading, 'ENGINE INSPECTION - CRANKSHAFT BEARING CLEARANCE'] : [heading];
    const db = caSupabase(headings.map((h, i) => ({ id: i + 1, content: 'Section: ' + h, metadata })));
    const rows = request.includes('run-out') ? [...candidates, { ...candidates[3], id: 'runout', title: runout, storage_path: runout }] : candidates;
    db.rpc = async name => ({ data: name === 'match_manual_figures' ? rows : [], error: null });
    const { d } = mockDeps([[]], { supabase: db, figures: { enabled: true, auto: true } });
    let prompt;
    d.stream = async (body, model, cb) => {
      prompt = body.contents.at(-1).parts[0].text;
      cb({ text: titles.includes(depression) ? 'Valve depression diukur sesudah valve seat insert dipasang.' : titles[0] ?? 'Belum ditemukan.', finishReason: 'STOP' });
    };
    await runWithDeps(d, () => generateResponseStream(metadata.Model, 'Teknisi', H(...history), request, () => {}));
    t(prompt.includes(heading) && JSON.stringify((d.meta.figures ?? []).map(f => f.title)) === JSON.stringify(titles),
      `${request} mengirim bagian manual dan ilustrasi pekerjaan yang sesuai`);
  }
  for (const q of ['harga valve seat cylinder head', 'berapa ukuran sensor crankshaft', 'gambar hydraulic relief valve seat', 'kirim gambar engine']) {
    t(!resolveQuestion(q, H(seatSpec), 'ZX200-5G').manualTopic?.matchFigureHeading, `topik berbeda tetap mengikuti permintaan baru: ${q}`);
  }

  for (const [before, request, section] of [
    ['Cek harga bucket', 'Jelaskn cr kerja travel motor', 'TRAVEL DEVICE - Travel Motor'],
    ['detail panjang boomnya dan beratnya berapa', 'fungsi unload valve jelaskan dengan detail', 'CONTROL VALVE - Unload Valve'],
  ]) {
    const turns = H(before);
    const metadata = { Model: 'ZX48U-5A', Kategori: 'TECHNICAL MANUAL' };
    const { d } = mockDeps([[{ text: 'Penjelasan.', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: caSupabase([{ id: 1, content: 'Section: ' + section, metadata }]),
    });
    const stream = d.stream;
    let contents = [];
    d.stream = (body, ...args) => { contents = body.contents; return stream(body, ...args); };
    const tools = [];
    await runWithDeps(d, () => generateResponseStream(metadata.Model, 'Teknisi', turns, request, () => {},
      ev => { if (ev.type === 'tool_call') tools.push(ev.tool); }));
    t(tools.includes('search_technical_manual') && !tools.includes('search_parts_catalog')
      && contents.length === 1 && contents[0].parts[0].text.includes(section) && !JSON.stringify(contents).includes(before),
      `${request} mengambil bagian manual unit aktif dan memulai topik baru`);
  }

  {
    const metadata = { Model: 'ZX200-5G', Kategori: 'ENGINE MANUAL' };
    const titles = ['ENGINE DISASSEMBLY - EXTERNAL PARTS DISASSEMBLY STEPS', 'ENGINE REASSEMBLY - FLYWHEEL HOUSING, FLYWHEEL & CRANKSHAFT PULLEY'];
    const rows = titles.map((section, id) => ({ id, metadata, content: 'Section: ' + section + '\nInjection pump with gear.' }));
    const { d } = mockDeps([[]], { supabase: caSupabase(rows) });
    let prompt = '';
    d.stream = async (body, model, cb) => { prompt = body.contents.at(-1).parts[0].text; cb({ text: 'Pompa injeksi.', finishReason: 'STOP' }); };
    await runWithDeps(d, () => generateResponseStream(metadata.Model, 'Teknisi', [], 'cara mengganti fip', () => {}));
    t(titles.every(title => prompt.includes(title)) && d.meta.confidence === 'high', 'penggantian FIP menarik kedua bagian engine manual untuk pelepasan dan pemasangan');
  }

  {
    const intentPrompts = [];
    const toolsCalled = [];
    const { d } = mockDeps([[{ text: 'Oke.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: caSupabase(['Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nCheck Swing Pilot Pressure 3.4-4.0 MPa.']),
      generate: async body => {
        const txt = body.contents?.[0]?.parts?.[0]?.text ?? '';
        if ((body.systemInstruction?.parts?.[0]?.text ?? '').includes('You read a technician')) {
          intentPrompts.push(txt);
          return { candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'parts', optimizedQuery: 'bucket parts' }) }] } }] };
        }
        return { candidates: [{ content: { parts: [{ text: '[]' }] } }] };
      },
    });
    await runWithDeps(d, () => generateResponseStream(
      'ZX200-5G', 'Hikmal', H('cek harga bucket'), 'unit tidak mau swing',
      () => {}, ev => { if (ev.type === 'tool_call') toolsCalled.push(ev.tool); },
    ));
    t(intentPrompts.length > 0 && intentPrompts[0].includes('unit tidak mau swing'), 'keluhan baru dibaca bersama percakapannya');
    t(toolsCalled.includes('search_technical_manual') && !toolsCalled.includes('search_parts_catalog'), 'keluhan baru tidak boleh jatuh ke search_parts_catalog walau model intent terkecoh');
  }

  {
    const calls = [];
    const CLUTCH = 'Section: T/C & T/M C&A - Clutch Oil Pressure\nModel: KCM 60ZV\nKategori: WORKSHOP MANUAL\nMain oil press. 1.3~1.6 MPa at 2300 rpm.';
    const { d } = mockDeps([[]], { supabase: caSupabase([CLUTCH], calls) });
    const hit = await runWithDeps(d, () => findCheckAdjustment('KCM 60ZV', 'Unit tidak bisa maju maupun mundur', ''));
    t(!!hit && hit.includes('Clutch Oil Pressure') && hit.includes('1.3~1.6 MPa'), 'KCM 60ZV: keluhan maju/mundur menarik T/C & T/M C&A - Clutch Oil Pressure');
    const callsAfterKcm = calls.length;
    const skip = await runWithDeps(d, () => findCheckAdjustment('ZX200-5G', 'Unit tidak bisa maju maupun mundur', ''));
    t(skip === null && calls.length === callsAfterKcm, 'unit non-KCM tidak memanggil query C&A tambahan');
  }

  {
    let sentBody = null;
    const CLUTCH = 'Section: T/C & T/M C&A - Clutch Oil Pressure\nModel: KCM 60ZV\nKategori: WORKSHOP MANUAL\nMain oil press. 1.3~1.6 MPa at 2300 rpm.';
    const { d } = mockDeps([[{ text: 'Tekanan clutch 1.3~1.6 MPa.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: caSupabase([CLUTCH]),
      generate: async body => {
        const sys = body.systemInstruction?.parts?.[0]?.text ?? '';
        if (sys.includes('You read a technician')) {
          return { candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'machine does not move transmission clutch' }) }] } }] };
        }
        return { candidates: [{ content: { parts: [{ text: '[]' }] } }] };
      },
    });
    const origStream = d.stream;
    d.stream = (b, m, cb, o) => { sentBody = b; return origStream(b, m, cb, o); };
    await runWithDeps(d, () => generateResponseStream('KCM 60ZV', 'Farid', [], 'Unit tidak bisa maju maupun mundur', () => {}));
    const userPrompt = sentBody?.contents?.[sentBody.contents.length - 1]?.parts?.[0]?.text ?? '';
    t(userPrompt.includes('Clutch Oil Pressure') && userPrompt.includes('1.3~1.6 MPa'), 'end-to-end KCM 60ZV: tekanan clutch ikut terkirim ke model');
  }

  return done();
};
