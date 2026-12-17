const { resolveQuestion, serviceIntervalHours, isPartsQuery, suite } = require('./helpers.cjs');

// Percakapan asli 14 Des 2026, ZX138MF-5G (tanpa nama). Pertanyaan terakhir
// dijawab "1 pail 20 L ... kapasitas tidak tercantum", padahal kapasitas
// engine coolant 19.0 L ada di Brosur Manual (SERVICE REFILL CAPACITIES).
const H = (...u) => u.map((c, i) => ({ id: String(i), role: 'user', content: c, timestamp: i }));
const RIWAYAT = H('Part ps 4000 jam', 'Klo coolany yg llc', 'Selain itu');

module.exports = async function () {
  const { t, done } = suite('lanjutan daftar PS yang tanya "berapa liter" keluar dari jalur CPM');

  const liter = resolveQuestion('Klo ganti coolantny brpa liter', RIWAYAT, 'ZX138MF-5G');
  t(liter.text.includes('Part ps 4000 jam'), 'konteks PS tetap terbawa ke pertanyaan (untuk komponen yang dimaksud)');
  t(serviceIntervalHours(liter.text) === null, 'kasus nyata 14 Des: "Klo ganti coolantny brpa liter" tidak lagi dijawab dari daftar CPM 4000 jam');
  t(!isPartsQuery(liter.text), 'pertanyaan kapasitas tidak masuk jalur parts');

  for (const q of ['oli mesin berapa liter', 'literny brp', 'how many liters of coolant']) {
    t(serviceIntervalHours(`Part ps 4000 jam\nLanjutan teknisi: ${q}`) === null, `lanjutan "${q}" → kapasitas, bukan CPM`);
  }

  for (const q of ['Klo coolany yg llc', 'Selain itu', 'harganya berapa', 'filter udaranya']) {
    const r = resolveQuestion(q, RIWAYAT, 'ZX138MF-5G');
    t(serviceIntervalHours(r.text) === '4000', `lanjutan "${q}" tetap di daftar PS 4000 jam`);
  }
  t(serviceIntervalHours('ps 500 oli berapa liter') === '500', 'interval disebut di kalimat yang sama → tetap jalur PS seperti sebelumnya');

  return done();
};
