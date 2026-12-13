const { tighteningComponent, findTighteningProcedure, selectFigures, arahPemasangan, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

const fig = (title, kategori = 'ENGINE MANUAL', keywords = []) => ({ id: title, kind: 'component', title, fig_code: null, doc_name: 'D', kategori, page_num: 1, storage_path: `${title}.webp`,
  part_numbers: [], keywords, caption: '', width: 1, height: 1, focus: null, pn_hit: false, lex_rank: 0.4, trgm_sim: 0.7, cos_sim: null });
const MESIN = ['4tnv88', 'yanmar', 'mesin', 'engine', 'kepala silinder', 'cylinder head'];
const I = (purpose, component, show = 'explicit') => ({ show, purpose, component, system: '', partNumbers: [], optional: false, fullSheet: false });

const CHUNK_TORSI = `Section: ENGINE MANUAL - Reassembly of Cylinder Head
Model: ZX48U-5A
Kategori: ENGINE MANUAL

Tighten the cylinder head bolts in 2 steps. First step: 1/2 of the final torque. Second step: final torque. Tighten in the sequence shown in (Figure 6-34). Apply engine oil to the threads.`;
const CHUNK_LAIN = `Section: ENGINE MANUAL - Intake Manifold
Model: ZX48U-5A
Kategori: ENGINE MANUAL

Tighten the intake manifold bolts in sequence shown in (Figure 6-5).`;

function fakeDb(calls) {
  const q = {
    select() { return q; },
    contains() { return q; },
    ilike(col, value) { calls.push(value); return q; },
    filter() { return q; },
    limit() { return q; },
    then(resolve) { return Promise.resolve({ data: [{ id: 11382, content: CHUNK_TORSI, metadata: {} }, { id: 1, content: CHUNK_LAIN, metadata: {} }], error: null }).then(resolve); },
  };
  return { from: () => q, rpc: async () => ({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('Jawaban & gambar ZX48U: torsi baut, gambar mesin');

  t(tighteningComponent('Cek torsi baut cyl head engine berapa') === 'cylinder head', 'singkatan "cyl head" → cylinder head', tighteningComponent('Cek torsi baut cyl head engine berapa'));
  t(tighteningComponent('torsi baut flywheel') === 'flywheel', 'torsi baut flywheel → flywheel');
  t(tighteningComponent('berat swing motor') === null, 'tanpa kata torsi → tidak mencari');

  const calls = [];
  const { d } = mockDeps([], { supabase: fakeDb(calls) });
  const isi = await runWithDeps(d, () => findTighteningProcedure('ZX48U-5A', 'Cek torsi baut cyl head engine berapa', ''));
  t(calls[0] === '%cylinder head bolt%', 'kueri ilike memakai nama komponen', calls[0]);
  t(isi?.includes('First step') && isi.includes('Figure 6-34') && !isi.includes('Intake Manifold'), 'prosedur dua tahap + urutan ikut, chunk komponen lain dibuang');
  const sudah = await runWithDeps(d, () => findTighteningProcedure('ZX48U-5A', 'torsi baut cylinder head', CHUNK_TORSI));
  t(isi?.includes('[CATATAN URUTAN') && isi.includes('Figure 6-34'), 'urutan hanya di gambar → catatan larangan mengarang pola');
  t(sudah && !sudah.includes('First step') && sudah.includes('[CATATAN URUTAN'), 'chunk sudah ada di data: tidak ditambah dua kali, catatan urutan tetap ikut');

  const kandidat = [
    fig('Mesin 4TNV88 (Yanmar TNV DI): Disassembly of Cylinder Head › Removal of intake manifold — Figure 6-5: intake manifold bolts, gasket, cylinder head', 'ENGINE MANUAL', [...MESIN]),
    fig('Mesin 4TNV88 (Yanmar TNV DI): Reassembly of Cylinder Head › Reassembly of cylinder head (kepala silinder) — Figure 6-33: cylinder head bolts, new cylinder head gasket', 'ENGINE MANUAL', [...MESIN, 'baut cylinder head', 'torsi baut cylinder head']),
  ];
  const torsi = selectFigures(I('spesifikasi', 'cylinder head bolt'), kandidat, 'ZX48U-5A').figures.map(f => f.title);
  t(torsi.length && torsi.every(x => /Figure 6-33/.test(x)), 'torsi baut cylinder head → Figure 6-33, bukan gambar baut intake manifold', torsi.join(' | '));

  const pompa = [
    fig('Mesin 4TNV88 (Yanmar TNV DI): Removal of injection pump — Figure 7-16: injection pump', 'ENGINE MANUAL', ['injection pump', 'fuel injection pump']),
    fig('Mesin 4TNV88 (Yanmar TNV DI): Installation of injection pump — Figure 7-27: injection pump', 'ENGINE MANUAL', ['injection pump', 'fuel injection pump']),
  ];
  const rakit = selectFigures(I('rakit', 'injection pump'), pompa, 'ZX48U-5A').figures.map(f => f.title);
  t(/Installation/.test(rakit[0] ?? '') && !rakit.some(x => /Removal/.test(x)), 'pasang injection pump → gambar Installation, gambar Removal tidak ikut', rakit.join(' | '));

  const bantu = selectFigures(I('umum', 'injection pump', 'helpful'), pompa, 'ZX48U-5A');
  t(!(bantu.suggestions ?? []).length, 'gambar bantuan (tidak diminta) tidak menambah gambar lain');

  const pump = [
    fig('Main Harness — bagian kiri atas: Coolant Temperature Sensor, Fuel Pump, Alternator, Refuelling Pump', 'CIRCUIT DIAGRAM', ['main harness', 'harness']),
    fig('PUMP DEVICE — gambar urai (hal. 059)', 'PARTS CATALOG', ['main pump', 'pump device', 'gambar urai']),
  ];
  const harness = selectFigures(I('bongkar', 'main pump'), pump, 'ZX48U-5A').figures.map(f => f.title);
  t(!harness.some(x => /Main Harness/.test(x)), 'main pump tidak cocok ke potongan harness yang hanya memuat kata main dan fuel pump terpisah', harness.join(' | '));
  t(arahPemasangan(I('bongkar', 'main pump'), 'gambar inner main pump').purpose === 'urai', 'inner main pump → gambar urai');
  t(arahPemasangan(I('bongkar', 'main pump'), 'cara bongkar inner main pump').purpose === 'bongkar', 'minta bongkar tetap bongkar');

  return done();
};
