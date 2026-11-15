const { resolveQuestion, isPartsQuery, findCheckAdjustment, generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('./helpers.cjs');

const H = (...u) => u.flatMap((c, i) => [{ id: `u${i}`, role: 'user', content: c, timestamp: i * 2 }, { id: `a${i}`, role: 'assistant', content: 'ok', timestamp: i * 2 + 1 }]);

function caSupabase(rows, calls = []) {
  const q = {
    select() { return q; },
    contains(col, v) { calls.push(['contains', col, v]); return q; },
    filter() { return q; },
    ilike() { return q; },
    or(v) { calls.push(['or', v]); return q; },
    limit() { return q; },
    then(resolve) { return Promise.resolve({ data: rows.map((content, id) => ({ id: id + 1, content })), error: null }).then(resolve); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('keluhan baru sesudah tanya harga + C&A KCM 60ZV');

  const swing = resolveQuestion('unit tidak mau swing', H('cek harga bucket'), 'ZX200-5G');
  t(!isPartsQuery(swing.text) && !/harga|bucket/i.test(swing.text), 'kasus nyata 13 Nov: "cek harga bucket" → "unit tidak mau swing" dicari sebagai keluhan');

  const campur = resolveQuestion('travel kiri lambat', H('pressure pompa 1 normal', 'harga seal kit center joint'), 'ZX200-5G');
  t(campur.text.includes('pressure pompa 1 normal') && !/harga/i.test(campur.text), 'konteks teknis sebelumnya tetap ikut, hanya tanya harga yang dilepas');

  const susulan = resolveQuestion('yang kanan berapa', H('harga filter udara luar'), 'ZX48U-5A');
  t(isPartsQuery(susulan.text), 'lanjutan tanya harga (bukan keluhan) tetap mewarisi niat harga');

  const hargaKeluhan = resolveQuestion('harga pompa yang bocor', H('cek harga bucket'), 'ZX200-5G');
  t(isPartsQuery(hargaKeluhan.text), 'pesan yang sendirinya minta harga tetap jalur parts');

  {
    const intentPrompts = [];
    const toolsCalled = [];
    const { d } = mockDeps([[{ text: 'Oke.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: caSupabase(['Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nCheck Swing Pilot Pressure 3.4-4.0 MPa.']),
      generate: async body => {
        const txt = body.contents?.[0]?.parts?.[0]?.text ?? '';
        if ((body.systemInstruction?.parts?.[0]?.text ?? '').includes('query classifier')) {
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
    t(!intentPrompts[0]?.includes('cek harga bucket'), 'analyzeIntent tidak menerima riwayat tanya harga saat muncul keluhan baru');
    t(toolsCalled.includes('search_technical_manual') && !toolsCalled.includes('search_parts_catalog'), 'keluhan baru tidak boleh jatuh ke search_parts_catalog walau model intent terkecoh');
  }

  {
    const calls = [];
    const CLUTCH = 'Section: T/C & T/M C&A - Clutch Oil Pressure\nModel: KCM 60ZV\nKategori: WORKSHOP MANUAL\nMain oil press. 1.8~2.1 MPa at 2400 rpm.';
    const { d } = mockDeps([[]], { supabase: caSupabase([CLUTCH], calls) });
    const hit = await runWithDeps(d, () => findCheckAdjustment('KCM 60ZV', 'Unit tidak bisa maju maupun mundur', ''));
    t(!!hit && hit.includes('Clutch Oil Pressure') && hit.includes('1.8~2.1 MPa'), 'KCM 60ZV: keluhan maju/mundur menarik T/C & T/M C&A - Clutch Oil Pressure');
    const callsAfterKcm = calls.length;
    const skip = await runWithDeps(d, () => findCheckAdjustment('ZX200-5G', 'Unit tidak bisa maju maupun mundur', ''));
    t(skip === null && calls.length === callsAfterKcm, 'unit non-KCM tidak memanggil query C&A tambahan');
  }

  {
    let sentBody = null;
    const CLUTCH = 'Section: T/C & T/M C&A - Clutch Oil Pressure\nModel: KCM 60ZV\nKategori: WORKSHOP MANUAL\nMain oil press. 1.8~2.1 MPa at 2400 rpm.';
    const { d } = mockDeps([[{ text: 'Tekanan clutch 1.8~2.1 MPa.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: caSupabase([CLUTCH]),
      generate: async body => {
        const sys = body.systemInstruction?.parts?.[0]?.text ?? '';
        if (sys.includes('query classifier')) {
          return { candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'machine does not move transmission clutch' }) }] } }] };
        }
        return { candidates: [{ content: { parts: [{ text: '[]' }] } }] };
      },
    });
    const origStream = d.stream;
    d.stream = (b, m, cb, o) => { sentBody = b; return origStream(b, m, cb, o); };
    await runWithDeps(d, () => generateResponseStream('KCM 60ZV', 'Farid', [], 'Unit tidak bisa maju maupun mundur', () => {}));
    const userPrompt = sentBody?.contents?.[sentBody.contents.length - 1]?.parts?.[0]?.text ?? '';
    t(userPrompt.includes('Clutch Oil Pressure') && userPrompt.includes('1.8~2.1 MPa'), 'end-to-end KCM 60ZV: tekanan clutch ikut terkirim ke model');
  }

  return done();
};
