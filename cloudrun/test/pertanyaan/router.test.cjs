const { detectFaultCodeInQuery, extractPartNumber, extractSearchTerms, isPartsQuery, detectForeignModel, resolveFaultCodes, analyzeIntent, docKategoriFor, namedManualCategory, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('router: fault-code detection & part-number extraction');

  const faultYes = [
    ['11006-2', '11006-2'],
    ['13006-02', '13006-02'],
    ['11302-4', '11302-4'],
    ['ENG:00436-04', 'ENG:00436-04'],
    ['ENG:0001D-02', 'ENG:0001D-02'],
    ['ENG:0006E-00', 'ENG:0006E-00'],
    ['fault engine eng:0001d-02 muncul, maksudnya apa', 'eng:0001d-02'],
    ['W:1208', 'W:1208'],
    ['CA2769', 'CA2769'],
    ['524286', '524286'],
    ['fault 11302-4 kadang muncul pas boom raise', '11302-4'],
    ['kode 11006-2 muncul kadang-kadang, unit jadi lambat', '11006-2'],
    ['di menu informasi 20101-02', '20101-02'],
  ];
  for (const [q, code] of faultYes) {
    const r = detectFaultCodeInQuery(q);
    t(r.isFaultCode && r.faultQuery.toUpperCase().includes(code.toUpperCase()), `fault code: "${q}" -> ${r.faultQuery}`);
  }
  const faultNo = ['blade naik turun lambat', 'cafe', 'CAFE-01', 'dead-1', 'berat operating 20000 kg', 'service 2000 jam',
    'berapa kapasitas oli mesin', 'swing lambat', 'PN YB60000068', 'valve clearance 4tnv88'];
  for (const q of faultNo) t(!detectFaultCodeInQuery(q).isFaultCode, `not a fault code: "${q}"`);

  const pnYes = [
    ['PN YB60000068', 'YB60000068'],
    ['YNM129150-14200', 'YNM129150-14200'],
    ['harga 1153004210', '1153004210'],
    ['YZ0108060850', 'YZ0108060850'],
    ['34820-66720', '34820-66720'],
    ['263E7-17091 ada stok?', '263E7-17091'],
  ];
  for (const [q, pn] of pnYes) t(extractPartNumber(q) === pn, `PN: "${q}" -> ${extractPartNumber(q)}`);
  for (const q of ['berapa kapasitas oli mesin', 'swing lambat', 'service 2000 jam'])
    t(extractPartNumber(q) === null, `no PN in "${q}"`);

  for (const q of ['part number seal dust swing bearing', 'berapa harga roller bawah', 'harga seal kit swing', 'harga promo idler', 'PN YB60000068'])
    t(isPartsQuery(q), `parts query: "${q}"`);
  for (const q of ['swing lambat', 'berapa kapasitas oli mesin', 'cek part seal kit lift cylinder'])
    t(!isPartsQuery(q), `left to analyzeIntent: "${q}"`);

  for (const q of ['berapa harga filter rp 100000', 'harga dibawah rp 50000', 'PM 2000', 'pkt 2000', 'ganti oli jam 2000'])
    t(!detectFaultCodeInQuery(q).isFaultCode, `price/interval phrase is not a fault code: "${q}"`);
  { const r = detectFaultCodeInQuery('harga rp 50000 kode 11006-2 muncul');
    t(r.isFaultCode && r.faultQuery === '11006-2', 'a real code after a price phrase is still found'); }

  { const terms = extractSearchTerms('ENG:0001D-02');
    t(terms.includes('0001D-2') && terms.includes('ENG: 0001D-02'), `hex Yanmar code gets search variants (${terms.join(' | ')})`); }

  t(['Part number filter udara Zaxis 200', 'part number filter udara zaxis 200 strip 5g', 'harga filter zx 200', 'cek ZX200'].every(q => detectForeignModel(q, 'ZX200-5G') === null), 'ucapan "Zaxis 200" (dikte suara, 9 Nov) = unit aktif, bukan unit asing');
  t(detectForeignModel('Filter hidrolik suction Zaxis 48 U', 'ZX200-5G') !== null && detectForeignModel('Berapa harga unit ZX210F-5G', 'ZX200-5G') !== null, 'unit lain tetap ditolak');
  t(detectForeignModel('ZX200 dan filter olinya', 'ZX200-5G') === null && detectForeignModel('KCM 60ZV transmission', 'ZW140') === 'KCM 60ZV', 'model aktif diikuti kata biasa dan wheel loader asing dipisahkan');
  const many = detectFaultCodeInQuery('S/N 123456, W:1208 dan 13006-02, W1208');
  t(many.codes.join() === 'W:1208,13006-02', 'kode nyata tetap dicari bersama serial number dan kode berulang hanya sekali');
  t(detectFaultCodeInQuery('W:1208\nLanjutan teknisi: sekarang CA2769').codes.join() === 'CA2769', 'kode baru menggantikan kode giliran lama');
  t(!detectFaultCodeInQuery('serial number 123456 dan 2000 jam').isFaultCode, 'serial dan jam operasi tidak jadi kode');
  const { d } = mockDeps([[]]);
  const absent = await runWithDeps(d, () => resolveFaultCodes(many.codes, 'ZW140', () => {}, 'en'));
  t(absent.type === 'rag_canned' && many.codes.every(code => absent.text.includes(code)), 'dua kode tanpa bukti masing-masing dilaporkan');
  const op = 'cek operational principle\nLanjutan teknisi: lihat troubleshooting manual';
  t(namedManualCategory(op) === 'TROUBLESHOOTING' && docKategoriFor(op, 'ZX48U-5A').kategori === 'TECHNICAL MANUAL' && docKategoriFor(op, 'ZW140').kategori === 'TROUBLESHOOTING', 'nama sumber gambar dan kategori teks mengikuti permintaan terakhir dan indeks model');
  for (const [type, inputFlag, search] of [['technical', false, true], ['parts', false, true], ['general', true, false], ['off_topic', true, false]]) {
    const { d } = mockDeps([[]], { generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ searchType: type, shouldSearch: inputFlag, optimizedQuery: 'pump 2 port B pressure' }) }] } }] }) });
    const intent = await runWithDeps(d, () => analyzeIntent('what is the pressure on pump 2 at port B?', []));
    t(intent.shouldSearch === search && intent.optimizedQuery.includes('2 port B'), `classifier konsekuen untuk ${type}, nomor pompa dan port tetap utuh`);
  }
  return done();
};
