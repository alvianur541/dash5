const { findSymptomSections, isSymptomQuery, isRpmDropComplaint, resetSymptomIndex, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

// Pertanyaan asli dari log chat 14 Des 2026 (ZX48U-5A). Tiga kali jawabannya
// "prosedur rpm drop belum tercantum" dan simtom terdekat yang disebut malah
// E-2 "engine does not start". A-1 baru ketemu setelah teknisi menulis
// "semua fungsi hidraulik".
const DARI_LOG = ['rpm drop', 'rpm drop saat beban hidraulik'];

const E1 = 'Section: TROUBLESHOOTING B - E-1 Starter does not rotate.\nModel: ZX48U-5A\nKategori: TECHNICAL MANUAL\nE-1 Starter does not rotate. Check key switch, starter relay, battery.';
const E2 = 'Section: TROUBLESHOOTING B - E-2 Even if starter rotates, engine does not start.\nModel: ZX48U-5A\nKategori: TECHNICAL MANUAL\nE-2 Even if starter rotates, engine does not start. Check fuel, engine stop solenoid, engine speed sensor.';
const E4 = 'Section: TROUBLESHOOTING B - E-4 Engine is difficult to start at low temperature.\nModel: ZX48U-5A\nKategori: TECHNICAL MANUAL\nE-4 Engine is difficult to start at low temperature. Check glow plug.';
const A1 = 'Section: TROUBLESHOOTING B - A-1 All actuator speeds are slow and power is weak.\nModel: ZX48U-5A\nKategori: TECHNICAL MANUAL\n1 | Monitor Engine Speed. | Refer to OPERATIONAL PERFORMANCE TEST / Engine Test. | Faulty engine unit\nKata kunci gejala (ID): semua gerakan lambat; semua aktuator lemah; tenaga hidrolik lemah; unit low power';
const E3 = 'Section: TROUBLESHOOTING B - E-3 Auto-idle system is faulty.\nModel: ZX48U-5A\nKategori: TECHNICAL MANUAL\nE-3 Auto-idle system is faulty. Engine speed does not return.';

function fakeSupabase(rows) {
  const q = {
    select() { return q; }, contains() { return q; }, filter() { return q; }, ilike() { return q; }, or() { return q; }, limit() { return q; },
    then(resolve) { return Promise.resolve({ data: rows.map(content => ({ content })), error: null }).then(resolve); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

// Reranker meniru log: kata "engine/drop" paling mirip ke section start.
function ranker() {
  const score = d => d.includes('E-2') ? 0.55 : d.includes('E-1') ? 0.5 : d.includes('E-4') ? 0.45 : d.includes('A-1') ? 0.3 : 0.1;
  return async (_q, docs, topN) => ({ source: 'google', results: docs.map((d, index) => ({ index, score: score(d) })).sort((a, b) => b.score - a.score).slice(0, topN) });
}

// Verifikator kecil yang "malas": selalu pilih kandidat pertama.
function verifikatorPertama(seen) {
  return async body => {
    const sys = body.systemInstruction?.parts?.[0]?.text ?? '';
    seen.push({ sys, user: body.contents[0].parts[0].text });
    return { candidates: [{ content: { parts: [{ text: '[1]' }] } }] };
  };
}

module.exports = async function () {
  const { t, done } = suite('simtom: "rpm drop" bukan masalah start (log 14 Des ZX48U-5A)');

  for (const q of DARI_LOG) {
    t(isSymptomQuery(q), `"${q}" dikenali sebagai keluhan`);
    t(isRpmDropComplaint(q), `"${q}" dikenali sebagai rpm turun saat mesin hidup`);
  }
  t(isRpmDropComplaint('engine speed drops when traveling') && isRpmDropComplaint('mesin ngedrop saat handle travel'), 'kalimat Inggris dan "ngedrop" ikut dikenali');
  t(!isRpmDropComplaint('engine susah hidup rpm drop waktu distarter') && !isRpmDropComplaint('mesin mogok tidak mau start'), 'keluhan start tidak diperlakukan sebagai rpm drop');
  t(!isRpmDropComplaint('boom turun sendiri') && !isRpmDropComplaint('harga swing motor'), 'boom turun sendiri / harga bukan rpm drop');

  for (const q of DARI_LOG) {
    resetSymptomIndex();
    const seen = [];
    const { d } = mockDeps([[]], { supabase: fakeSupabase([E1, E2, E4, E3, A1]), rerank: ranker(), generate: verifikatorPertama(seen) });
    const r = await runWithDeps(d, () => findSymptomSections('ZX48U-5A', ['engine speed drops', q], q, q));
    t(r.length === 1 && r[0] === A1, `"${q}" → A-1 dipilih, bukan E-2`);
    t(seen.length === 1 && !/E-1|E-2|E-4/.test(seen[0].user) && seen[0].user.includes('A-1'), 'section start tidak ikut ditawarkan ke verifikator');
    t(/rpm dropping under hydraulic load/.test(seen[0].sys) && /never a starting problem/.test(seen[0].sys), 'prompt verifikator memberi contoh rpm drop → A-1');
  }

  {
    resetSymptomIndex();
    const seen = [];
    const { d } = mockDeps([[]], { supabase: fakeSupabase([E1, E2, E4, A1]), rerank: ranker(), generate: verifikatorPertama(seen) });
    const r = await runWithDeps(d, () => findSymptomSections('ZX48U-5A', ['engine does not start'], 'starter muter tapi mesin tidak mau hidup', 'starter muter tapi mesin tidak mau hidup'));
    t(r[0] === E2, 'keluhan "tidak mau hidup" tetap dapat E-2 (section start tidak disaring)');
  }

  return done();
};
