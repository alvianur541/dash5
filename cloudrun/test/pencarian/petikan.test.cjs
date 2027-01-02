const { suite, tanpaUlangan, registerEvidence, runWithDeps, mockDeps, potongPetikan, cariPetikan, tambahanPetikan, susunPetikan, detectForeignModel, detectFaultCodeInQuery, rankAndSelect, searchTechnicalManualMulti, rapikanEjaan, assemblyRequest } = require('../helpers.cjs');

const isi = (n, kata) => Array.from({ length: n }, (_, i) => `${kata} line ${i} keeps the frame durable and clean.`).join('\n');
const brosur = { id: 1, metadata: { Model: 'ZX138MF-5G', Kategori: 'BROSUR MANUAL' }, content: `Section: Durability - Strengthened Travel\nModel: ZX138MF-5G\nKategori: BROSUR MANUAL\n\n${isi(30, 'Cover')}\n\n### Relief Valve Settings\n- Implement circuit: 34.3 MPa\n- Travel circuit: 34.3 MPa (350 kgf/cm2)` };
const lain = Array.from({ length: 20 }, (_, i) => ({ id: 10 + i, metadata: { Model: 'ZX138MF-5G', Kategori: 'OPERATOR MANUAL' }, content: `Section: TRAVEL OPERATION ${i}\nModel: ZX138MF-5G\nKategori: OPERATOR MANUAL\nDocument: OM\n\n${isi(12, 'Travel lever')}` }));
const baris = [brosur, ...lain];

module.exports = async function () {
  const { t, done } = suite('petikan: fakta pendek di potongan panjang tetap ditemukan');

  const bagian = potongPetikan(brosur);
  t(bagian.length > 1 && bagian.every(p => p.teks.length <= 1300), 'potongan panjang dibagi');
  t(/### Relief Valve Settings\n.*\n.*Travel circuit: 34\.3 MPa/.test(bagian.at(-1).teks), 'nilai tetap bersama judulnya');
  t(bagian.map(p => p.teks).join('\n').includes('Cover line 29'), 'tidak ada baris yang hilang');
  t(!potongPetikan({ id: 2, content: 'Section: X\n\n<tr><td>Fuse</td><td>5 A</td></tr>' })[0].teks.includes('<'), 'tag tabel dibersihkan');

  const atas = cariPetikan(baris, 'travel relief pressure', 3);
  t(atas[0].baris === brosur && atas[0].teks.includes('34.3 MPa'), 'kata langka menang atas kata yang sering muncul');
  t(cariPetikan(baris, 'travel relief pressure', 3, b => b.metadata.Kategori === 'OPERATOR MANUAL').every(p => p.baris !== brosur), 'saringan dokumen dipatuhi');

  const tambahan = tambahanPetikan(baris, 'travel relief pressure', 'berapa tekanan relief travel', [lain[0].content], () => true);
  const blok = susunPetikan(tambahan).find(b => b.id === 1);
  t(blok.id === 1 && blok.content.startsWith('Section: Durability - Strengthened Travel\nModel: ZX138MF-5G\nKategori: BROSUR MANUAL'), 'petikan membawa sumbernya');

  const { d } = mockDeps([]);
  d.rerank = async (_q, docs, n) => ({ results: docs.slice(0, n).map((_, index) => ({ index, score: 0.5 })), source: 'google' });
  const hasil = await runWithDeps(d, () => rankAndSelect('travel relief pressure', [lain[0].content], [], true, false, 4, 0, tambahan));
  t(hasil.content.includes('Travel circuit: 34.3 MPa') && hasil.evidence.some(e => e.document_id === 1), 'petikan ikut dikirim bersama buktinya');
  const panjang = { id: 40, metadata: { Model: 'ZX138MF-5G', Kategori: 'WORKSHOP MANUAL' }, content: `Section: PUMP DEVICE\nModel: ZX138MF-5G\nKategori: WORKSHOP MANUAL\nDocument: WM\n\n${isi(70, 'Housing')}\n\n### Relief Pressure\nPump relief pressure is 33.3 MPa at fast idle.\n${isi(30, 'Shaft')}` };
  const katalog = { ...panjang, id: 41, metadata: { Model: 'ZX138MF-5G', Kategori: 'PARTS CATALOG' }, content: panjang.content.replace('WORKSHOP MANUAL', 'PARTS CATALOG') };
  const kirim = async (need, kedua) => {
    const { d: x } = mockDeps([], { manual: () => [...baris, panjang, katalog], niat: { need, photo: false } });
    x.rerank = d.rerank;
    return runWithDeps(x, async () => { registerEvidence([lain[0], panjang, katalog]); return rankAndSelect('pump relief pressure', [lain[0].content, kedua.content], [], true, false, 4, 0, []); });
  };
  const ringkas = await kirim('fact', panjang);
  t(ringkas.content.includes('33.3 MPa') && ringkas.content.length < lain[0].content.length + 3400 && panjang.content.length > 4500, 'chunk panjang di urutan bawah dikirim bagian intinya saja', String(ringkas.content.length));
  t(ringkas.evidence.some(e => e.document_id === 40 && e.document === 'WM' && ringkas.content.includes(e.content)), 'bagian inti tetap membawa nomor dan nama dokumennya');
  t((await kirim('procedure', panjang)).content.includes(panjang.content), 'prosedur dikirim utuh');
  t((await kirim('fact', katalog)).content.includes(katalog.content), 'daftar part dikirim utuh');
  const ulangan = [{ content: 'Section: A\nModel: X\n\nPump relief 33.3 MPa at fast idle\nShaft line one' }, { content: 'Section: A - inti\nModel: X\n\nPump  relief 33.3 MPa at fast idle' }, { content: 'Section: B\nModel: X\n\nPump relief 34.3 MPa at fast idle' }];
  t(tanpaUlangan(ulangan).length === 2 && !tanpaUlangan(ulangan).includes(ulangan[1]) && tanpaUlangan([ulangan[0], { ...ulangan[0] }]).length === 1, 'potongan yang isinya sudah termuat di potongan lain tidak dikirim dua kali');

  t(hasil.confidence === 'high', 'tingkat keyakinan tidak berubah karena petikan');
  const sudah = await runWithDeps(d, () => rankAndSelect('travel relief pressure', [brosur.content], [], true, false, 4, 0, tambahan));
  t(sudah.content.split('Travel circuit: 34.3 MPa').length === 2, 'potongan yang sudah terpilih tidak diulang');

  const M = 'ZX138MF-5G';
  const chunk = (id, content, Kategori = 'PARTS CATALOG') => ({ id, content, metadata: { Model: M, Kategori } });
  const terbatas = chunk(30, `Section: TRAVEL DEVICE\nModel: ${M}\nKategori: PARTS CATALOG\nDocument: Katalog A\n\nBerlaku  : khusus ${M} (S/N 000001-)\nTravel relief valve | 4450002`);
  t(/^Berlaku\s*: khusus ZX138MF-5G \(S\/N 000001-\)$/m.test(susunPetikan(potongPetikan(terbatas))[0].content), 'batas nomor seri ikut di petikan');

  const barisTabel = (dari, n) => Array.from({ length: n }, (_, i) => `| Item pemeriksaan nomor ${dari + i} pada unit | ${dari + i} | MPa |`).join('\n');
  const tabel = chunk(31, `Section: STANDARD\nModel: ${M}\n\n### Settings\n| Circuit | Condition | Unit |\n|---|---|---|\n${barisTabel(1, 30)}\n| Travel relief pressure | 34.3 | MPa |`);
  const potonganTabel = potongPetikan(tabel);
  t(potonganTabel.length > 1 && potonganTabel.slice(1).every(p => susunPetikan([p])[0].content.includes('| Circuit | Condition | Unit |')), 'baris tabel tetap bersama nama kolomnya');
  t(susunPetikan(potonganTabel)[0].content.split('| Circuit | Condition | Unit |').length === 2, 'nama kolom tidak diulang bila tabelnya utuh');
  const html = chunk(32, `Section: STANDARD\nModel: ${M}\n\n<table><tr><th>Circuit</th><th>Condition</th></tr>${Array.from({ length: 40 }, (_, i) => `<tr><td>Item\npemeriksaan ${i}</td><td>${i} MPa</td></tr>`).join('')}</table>`);
  t(susunPetikan([potongPetikan(html).at(-1)])[0].content.includes('Circuit | Condition'), 'tabel HTML juga membawa nama kolom');
  const pin = chunk(33, `Section: CONNECTOR\nModel: ${M}\n\n${Array.from({ length: 40 }, (_, i) => `Pin ${i + 1} | kabel ${i} L=biru | engine side`).join('\n')}`);
  t(!susunPetikan([potongPetikan(pin).at(-1)])[0].content.includes('Pin 1 |'), 'baris data pertama tidak dikira nama kolom');

  const harga = chunk(37, `Section: PROMO\nModel: ${M}\n\nHTCDH1C | HAP ENG OIL | Rp 591.600 | 15%\n${Array.from({ length: 40 }, (_, i) => `44500${10 + i} | FILTER ${i} | Rp ${i}00.000 | 25%`).join('\n')}`);
  t(!susunPetikan([potongPetikan(harga).at(-1)])[0].content.includes('591.600'), 'harga part lain tidak dikira nama kolom');
  const mode = chunk(38, `Section: P0123\nModel: ${M}\n\n| Fault mode | [Limited operation]: The engine operation is limited. |\n|---|---|\n${Array.from({ length: 30 }, (_, i) => `| Check point ${i} of the harness | Measure terminal ${i} |`).join('\n')}`);
  t(!susunPetikan([potongPetikan(mode).at(-1)])[0].content.includes('Limited operation'), 'baris isi yang panjang tidak dikira nama kolom');
  const format = chunk(39, `Section: CONNECTOR\nModel: ${M}\n\nFormat: No | ukuran sq | warna | FROM -> TO. FROM/TO berupa nomor pin\n${Array.from({ length: 40 }, (_, i) => `${i} | 0.5 | PG | MC-${i} -> ECF-${i}`).join('\n')}`);
  t(susunPetikan([potongPetikan(format).at(-1)])[0].content.includes('Format: No | ukuran sq'), 'keterangan format kabel ikut dibawa');

  const kembar = [chunk(34, terbatas.content), chunk(35, terbatas.content, 'PROMO')];
  const hanyaKatalog = tambahanPetikan(kembar, 'zzz', '', [terbatas.content], b => b.metadata.Kategori === 'PARTS CATALOG');
  t(hanyaKatalog.length === 1 && hanyaKatalog[0].baris.id === 34, 'isi kembar tetap mengikuti kategori yang diminta');

  const kosongDb = new Proxy({ then: f => f({ data: [] }) }, { get: (o, k) => (k === 'then' ? o.then : () => kosongDb) });
  const cariTanpaDb = async (isiManual, skor) => {
    const { d: x } = mockDeps([], { supabase: kosongDb, manual: () => isiManual, embed: async () => { throw new Error('embedding mati'); }, rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: skor })), source: 'google' }) });
    return runWithDeps(x, () => searchTechnicalManualMulti(['travel relief pressure'], M));
  };
  const cadangan = await cariTanpaDb([tabel], 0.9);
  t(cadangan.hasResults && cadangan.content.includes('Travel relief pressure | 34.3'), 'pencarian lain kosong: manual di memori tetap dipakai');
  t((await cariTanpaDb([tabel], 0.01)).confidence === 'low', 'cadangan yang tidak cocok tetap berkeyakinan rendah');
  const tidakAda = await cariTanpaDb([chunk(36, `Section: CABIN\nModel: ${M}\n\nWiper blade`)], 0.9);
  t(!tidakAda.hasResults && !!tidakAda.ragError, 'tidak ada yang cocok: gangguan tetap dilaporkan');

  const duaSistem = tambahanPetikan([chunk(40, 'Section: Swing\nSwing relief pressure | 25.5 MPa'), chunk(41, 'Section: Travel\nTravel relief pressure | 34.3 MPa'), chunk(42, 'Section: Umum\nRelief pressure tolerance | 1 MPa')], 'travel relief pressure', '', [], () => true);
  const satuSistem = await runWithDeps(d, () => rankAndSelect('travel relief pressure', [lain[0].content], [], true, false, 4, 0, duaSistem));
  t(satuSistem.content.includes('34.3 MPa') && !satuSistem.content.includes('25.5 MPa'), 'nilai swing tidak ikut di pertanyaan travel');
  t(satuSistem.content.includes('tolerance | 1 MPa'), 'petikan umum tanpa nama sistem tetap ikut');
  const mesin = await runWithDeps(d, () => rankAndSelect('engine rpm drops travel lever', [lain[0].content], [], false, false, 4, 0, duaSistem));
  t(mesin.content.includes('25.5 MPa'), 'keluhan engine tidak disaring per sistem');

  t(['zx65-5a', 'zx65us', 'ZX65U-5A', 'zx65usb'].every(s => detectForeignModel(s, 'ZX65USB-5A') === null), 'singkatan ZX65USB dikenali');
  t(['ZX65B-5A', 'zx65sb'].every(s => detectForeignModel(s, 'ZX65USB-5A') !== null), 'akhiran yang tidak dikenal bukan unit aktif');
  t(['zx138-5', 'zx138mf', 'zx138m-5g', 'zaxis 138'].every(s => detectForeignModel(s, M) === null) && detectForeignModel('zx138f-5g', M) !== null, 'singkatan ZX138MF dikenali');

  t(detectForeignModel('zx138-5 kunci L head cylinder', 'ZX138MF-5G') === null, 'ZX138-5 = unit aktif ZX138MF-5G');
  for (const kalimat of ['Unit zx138-5 . buka head cylinder bucket pakai kunci L ukuran berapa', 'zx200-5 travel lemah', 'ZW140-5 tidak bisa mundur', 'zx 48-5 mesin mati'])
    t(!detectFaultCodeInQuery(kalimat).isFaultCode, 'nama unit bukan fault code: ' + kalimat);
  t(detectFaultCodeInQuery('zx138-5 muncul 11006-2').codes.join() === '11006-2', 'kode di samping nama unit tetap terbaca');
  t(detectFaultCodeInQuery('ENG:00436-04').isFaultCode && detectFaultCodeInQuery('MC 13006-2').isFaultCode && detectFaultCodeInQuery('muncul E: 1100').isFaultCode, 'kode berawalan tetap terbaca');
  const kosong = [{ id: 9, content: 'Section: INDEX\nModel: ZX138MF-5G', metadata: { Model: 'ZX138MF-5G' } }];
  t(tambahanPetikan(kosong, 'travel relief', '', [kosong[0].content], () => true).length === 0, 'chunk berisi judul saja tidak menggagalkan pencarian');
  t(detectForeignModel('zx200-5 travel lemah', 'ZX200-5G') === null, 'ZX200-5 = unit aktif ZX200-5G');
  t(detectForeignModel('zx200-3 travel lemah', 'ZX200-5G') !== null, 'ZX200-3 generasi lain');
  t(detectForeignModel('zx210h-5g', 'ZX200-5G') !== null && detectForeignModel('zx200-5g', 'ZX138MF-5G') !== null, 'unit lain tetap dikenali');

  for (const [salah, benar] of [['Cek hrga swing bearing', 'Cek harga swing bearing'], ['hrgny brp', 'hargany brp'], ['harganya', 'harganya'], ['hargai waktu', 'hargai waktu']]) {
    t(rapikanEjaan(salah) === benar, `ejaan: ${salah}`);
  }
  t(!!assemblyRequest(rapikanEjaan('Cek hrga swing bearing'), [], 'ZX200-5G'), 'salah ketik harga tetap masuk jalur harga komponen');

  return done();
};
