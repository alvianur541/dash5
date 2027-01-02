const { resolveQuestion, detectFaultCodeInQuery, SERVICE_INTERVAL_RE, suite } = require('../helpers.cjs');

const H = (...u) => u.map((c, i) => ({ id: String(i), role: 'user', content: c, timestamp: i }));

module.exports = async function () {
  const { t, done } = suite('periodic service "ps 1000" bukan fault code; topik baru pendek tidak digabung topik lama');

  for (const q of ['Part ps 1000 jam', 'Rincikan part ps1000', 'Harga filter untuk ps 2000', 'PS1000']) {
    t(!detectFaultCodeInQuery(q).isFaultCode && SERVICE_INTERVAL_RE.test(q), `kasus nyata 16 Nov "${q}" → jalur periodic service, bukan fault code`);
  }
  for (const q of ['11000-2', 'MC 11000-02', 'E 11000-2']) {
    t(detectFaultCodeInQuery(q).isFaultCode, `fault code asli "${q}" tetap dikenali`);
  }

  const sag = resolveQuestion('track sag', H('volume cairan yang dihasilkan dalam satu putaran pompa adalah pengertian dari', 'bukan pump flow rate?', 'selenoid valve yang ada di unit apa aja'), 'ZX200-5G');
  t(sag.text === 'track sag', 'kasus nyata 15 Nov: "track sag" tidak digabung dengan pertanyaan solenoid & pompa sebelumnya');
  t(resolveQuestion('test', H('unit tidak bisa swing'), 'ZX48U-5A').text === 'test', '"test" berdiri sendiri, bukan dibaca sebagai uji swing');

  const ikut = [
    ['berapa jam sekali', 'endapan dan air pada tangki harus dibuang'],
    ['Jadi ganti nama nih', 'Apa itu landcros'],
    ['bukan pump flow rate?', 'volume cairan yang dihasilkan dalam satu putaran pompa adalah pengertian dari'],
    ['Cek di list cpm dll', 'Parts untuk service 1000 jam'],
    ['Cek lg', 'Rincikan part ps1000'],
    ['yang kanan berapa', 'harga filter udara luar'],
  ];
  for (const [q, lalu] of ikut) t(resolveQuestion(q, H(lalu), 'ZX200-5G').text.includes(lalu), `lanjutan "${q}" tetap membawa "${lalu}"`);
  return done();
};
