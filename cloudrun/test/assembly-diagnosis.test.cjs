const { suite, pilihPnHarga, mockDeps, runWithDeps, resolvePartsQuery, assemblyRequest, isShortFollowUp, findSymptomSections, PROMO_KATEGORI } = require('./helpers.cjs');

const model = 'ZX200-5G';
const row = (id, title, parts, category = 'PARTS CATALOG') => ({
  id, metadata: { Model: model, Kategori: category },
  content: `Section: ${title}\nModel: ${model}\nKategori: ${category}\nDocument: Parts\n\n${parts}`,
});
const users = (...turns) => turns.map(content => ({ role: 'user', content }));

module.exports = async () => {
  const { t, done } = suite('Harga komponen utuh dan diagnosis lapangan');
  const main = 'Section: OIL COOLER\n00 | 9876543 | COOLER;OIL | qty:1\n01 | 9876544 | BOLT | qty:2\n02 | 9876545 | HOSE;OIL | qty:1';
  t(pilihPnHarga(main, ['harga oil cooler']).join() === '9876543', 'pencarian umum memprioritaskan nama barang lengkap meski tanpa ASSY');
  const bucket = row(1, 'BUCKET 0.8m3', '00 | 1234567 | BUCKET | qty:1\n01 | 1234568 | CUTTER;SIDE | qty:1\n02 | 1234569 | BOLT | qty:8\n03 | 1234570 | BUCKET PIN | qty:2');
  const travel = row(2, 'TRAVEL DEVICE', '00 | 2222222 | TRAVEL-DEVICE | qty:2\n01 | 3333333 | MOTOR;OIL | qty:2');
  const promo = row(3, 'PROMO', '4444444 | SWING CIRCLE ZX200-5G | Rp 50 [Unit: ZX200-5G]\n5555555 | SWING CIRCLE ZX210LC | Rp 30 [Unit: ZX200-5G]\n6666666 | SWING CIRCLE | Rp 40 [Unit: ZX200-3]\n7777777PI | TRAVEL-DEVICE | Rp 10 [Unit: ZX200-5G,ZX210F-5G]', PROMO_KATEGORI);
  const cyl = row(4, 'BOOM CYLINDER (L)', '00 | 8888888 | CYL.;BOOM | qty:1\n01 | 8888889 | SEAL | qty:1');
  let data = [bucket, travel, promo, cyl];
  let searches = 0, ai = 0, pns = [];
  const db = {
    from() { searches++; return this; }, select() { return this; }, contains() { return this; },
    in() { return this; }, filter() { return this; }, order() { return this; }, limit: async () => ({ data }),
  };
  const { d } = mockDeps([[]], { supabase: db, embed: async () => { ai++; return []; }, rerank: async () => { ai++; return { results: [] }; },
    generate: async () => { ai++; return {}; }, webPrice: async pn => {
      pns.push(pn);
      return [{ pn, nama: 'Part', harga: 'Rp 30' }, { pn: pn + 'X', nama: 'BOLT', harga: 'Rp 10' }];
    } });
  const run = (q, ...prior) => runWithDeps(d, () => resolvePartsQuery(q, users(...prior), model));
  const env = process.env.PROMO_UJI;
  try {
    process.env.PROMO_UJI = 'on';
    const a = await run('harga bucket');
    t(a.type === 'rag_found' && pns.join() === '1234567' && !/BOLT|CUTTER|PIN/.test(a.content) && a.evidence.length === 1 && !a.evidence[0].content.includes('BOLT'), 'baris bucket utuh saja, termasuk bukti dan harga web');
    t(searches === 1 && ai === 0, 'satu query katalog, tanpa embedding, intent model, atau rerank');
    const b = await run('Klo harga swing bearing');
    t(b.content?.includes('4444444') && !/5555555|6666666/.test(b.content), 'alias swing circle, periksa model per baris promo');
    const c = await run('klo harganya kena berapa', 'berat travel device piro');
    t(c.content?.includes('2222222') && !c.content.includes('MOTOR'), 'harga lanjutan mengacu ke device, tanpa motor');
    const r = await run('yang reman kan ada', 'berat travel device piro', 'klo harganya kena berapa');
    t(r.content?.includes('7777777PI') && !r.content.includes('2222222'), 'lanjutan reman mempertahankan komponen dan membatasi varian');
    const cy = await run('Harga cylinder boom brpa');
    t(cy.content?.includes('8888888') && !cy.content.includes('SEAL'), 'nama silang cylinder boom sesuai baris katalog');
    for (const q of ['harga kit seal bucket', 'harga pin bucket', 'harga bucket dan arm', 'harga bucket 1234567', 'harga bolt swing bearing', 'cara cek swing device', 'harga paket OH travel device']) {
      t(!assemblyRequest(q, [], model), `jalur biasa untuk ${q}`);
    }
    process.env.PROMO_UJI = 'off';
    data = [promo, row(5, 'SWING CIRCLE', '01 | 1234568 | BOLT | qty:1')];
    pns = [];
    t((await run('harga swing circle')).type === 'rag_canned' && !pns.length, 'promo nonaktif dan tidak ada assembly, tanpa fallback ke baut');
    data = [bucket, ...Array.from({length: 6}, (_, i) => row(i+6, 'BUCKET 1.2m3', `00 | 123456${i} | BUCKET | qty:1`))];
    const ask = await run('harga bucket');
    t(ask.text?.includes('0.8 / 1.2') && !pns.length, 'banyak varian, minta kapasitas sebelum memanggil harga');
    const cap = await run('0,8 m3', 'harga bucket');
    t(cap.content?.includes('1234567') && !cap.content.includes('1.2m3'), 'jawaban kapasitas desimal memilih varian');
    data = [row(21, 'TROUBLESHOOTING S-1 - Swing is slow or unmoving.', 'Procedure Inspection Method'),
      row(22, 'TROUBLESHOOTING F-3 - Some cylinders are not operated or speeds', 'are slow.\nProcedure Inspection Method')];
    for (const [q, expected] of [['Unit tidak bisa swing', 'S-1'], ['Boomnya lambat', 'F-3']]) {
      const found = await runWithDeps(d, () => findSymptomSections(model, [q], q, q));
      t(found.length === 1 && found[0].includes(expected) && !ai, `${q} langsung ke ${expected} tanpa model tambahan`);
    }
    t(!isShortFollowUp('boomnya lambat', users('cek rpm')), 'keluhan singkat tidak dibatasi delapan kalimat');
  } finally {
    if (env === undefined) delete process.env.PROMO_UJI;
    else process.env.PROMO_UJI = env;
  }
  return done();
};
