const { suite, mockDeps, runWithDeps, rankAndSelect, rerankDocs, potongPetikan, susunPetikan, cariPetikan } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('RAG: bukti dokumen panjang dan kepala tabel');
  const filler = 'travel relief pressure '.repeat(600);
  const long = `Section: Travel\n${filler}P1234-02 check valve TEST-MIDDLE ${filler}LEFT brake TEST-LATE ${filler}`;
  const docs = ['short', long, ...['A', 'B'].map(x => 'x'.repeat(8100) + 'TEST-' + x)];
  let sent;
  const { d } = mockDeps([], {
    resolvedQuestion: { text: 'left brake' },
    rerank: async (_, inputs) => {
      sent = inputs;
      return { results: [{ index: 3, score: 0.9 }, { index: 1, score: 0.7 }] };
    },
  });
  const result = await runWithDeps(d, () => rerankDocs('travel relief pressure P1234-02 check valve', docs, 2));
  t(sent.length === docs.length && sent[0] === docs[0] && sent.every(s => s.length <= 8000), 'satu input per dokumen sesuai batas');
  t(sent[1].startsWith('Section: Travel') && sent[1].includes('P1234-02 check valve TEST-MIDDLE') && sent[1].includes('LEFT brake TEST-LATE'), 'kata pembeda kueri dan konteks di antara pengulangan');
  t(sent[2].endsWith('TEST-A') && sent[3].endsWith('TEST-B'), 'ekor berbeda tanpa kecocokan kata');
  t(result.docs[0].content === docs[3] && result.docs[1].content === long, 'indeks menunjuk ke dokumen asli utuh');
  const excerpt = row => susunPetikan(cariPetikan([row], 'needle', 1))[0].content;
  const fillerRows = Array.from({ length: 70 }, (_, i) => `| Circuit ${i} | TEST CONDITION | ${i} |`).join('\n');
  const first = '| Circuit | Condition | Pressure (MPa) |';
  const second = '| Channel | Profile | Load (%) |';
  const separator = '\n|---|:---:|---:|\n';
  const tables = { id: 1, content: first + separator + fillerRows + '\n' + second + separator + fillerRows + '\n| needle | idle | 21 |' };
  const picked = excerpt(tables);
  t(picked.includes(second) && !picked.includes(first), 'kolom persen dari tabel kedua tanpa kolom tabel pertama');
  const whole = susunPetikan(potongPetikan(tables))[0].content;
  t([first, second].every(h => whole.split(h).length === 2), 'tabel utuh tidak mengulang judul');
  const gap = 'other row filler '.repeat(45) + '\n' + 'data row '.repeat(42) + '\n';
  for (const heading of ['| Circuit | Condition | Unit |', '| Alpha | Beta |', 'Source | Destination']) {
    const row = { id: 2, content: `Section: Settings\n${heading}\n${gap}needle relief pressure | TEST-C` };
    t(excerpt(row).includes(heading), `kepala tanpa garis dengan teks sela: ${heading}`);
  }
  const reset = { id: 3, content: first + separator + fillerRows + '\n### New subject\n' + gap + 'needle | TEST-C' };
  t(!excerpt(reset).includes(first), 'kolom tidak menyeberangi judul bagian');
  const adjacent = { id: 4, content: first + separator + fillerRows + '\n\n| Alpha | Beta |\n' + gap + 'needle | TEST-C' };
  t(excerpt(adjacent).includes('| Alpha | Beta |') && !excerpt(adjacent).includes(first), 'tabel baru tanpa garis setelah jeda');
  const interrupted = { id: 5, content: second + separator + 'note '.repeat(160) + '\n' + 'details '.repeat(102) + '\n' + 'needle | TEST-C | 55 '.repeat(20) };
  const subset = potongPetikan(interrupted).slice(1);
  t(susunPetikan(subset)[0].content.includes(second), 'petikan berturut tanpa kepala asal membawa kolom');
  const oversized = ['x'.repeat(300000), 'y'.repeat(210000), 'important'];
  await runWithDeps(d, () => rankAndSelect('travel', oversized, [], false, false, 2, 0));
  t(sent.includes('important') && sent.every(s => s.length <= 8000), 'dokumen besar tidak menghalangi kandidat kecil berikutnya');
  const values = { id: 6, content: 'Travel | 31.4 MPa\n' + fillerRows + '\nneedle | 12 MPa' };
  t(!excerpt(values).includes('31.4 MPa'), 'nilai dengan satuan bukan nama kolom');
  const tiny = { id: 7, content: first + separator + 'note '.repeat(160) + '\n' + 'details '.repeat(111) + '\nneedle | TEST-C | 55' };
  t(excerpt(tiny).includes(first), 'penggabungan sisa pendek tetap menyertakan kolom');
  await runWithDeps(d, () => rerankDocs('travel', Array(31).fill(long), 2));
  t(sent.length === 30 && sent.every(s => s.length <= 8000), 'batas jumlah dan panjang input langsung');
  const loose = { id: 8, content: first + separator + fillerRows + '\nNext table\n| Mode | Speed |\n' + gap + 'needle | 21' };
  t(excerpt(loose).includes('| Mode | Speed |') && !excerpt(loose).includes(first), 'judul kedua diapit teks biasa tanpa garis');
  return done();
};
