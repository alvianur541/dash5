const {suite, langDirective} = require('../helpers.cjs');
module.exports = async function () {
  const {t, done} = suite('plain answer copy');
  for (const lang of ['id', 'en']) t(/em dash/i.test(langDirective(lang)), `avoid em dash: ${lang}`);
  const {plainCopy} = require('../../dist/orchestrator.cjs');
  const sample = '### ✨ Engine — Settings\n⚠️ `ZX200-5G` · ENG:00436-04 · 3–5 MPa · −10 °C → ≤ 5 Ω';
  t(plainCopy?.(sample) === sample.replace('✨ ', '').replace(' — ', ': '), 'preserve technical symbols and warnings');
  t(plainCopy?.('| PN | — |\n| A-1 | 2 |') === '| PN | - |\n| A-1 | 2 |', 'preserve empty table markers');
  t(plainCopy('- **Kondisi:** —\n- **Cara cek:** — ukur') === '- **Kondisi:** -\n- **Cara cek:** ukur', 'empty or labelled value never gets a double colon');
  t(plainCopy('tekanan 10—15 MPa, 3 — 5 mm') === 'tekanan 10–15 MPa, 3 – 5 mm', 'numeric range stays a range');
  const literal = '`A—B` https://example.org/a—b';
  t(plainCopy(literal) === literal, 'code and links stay intact');
  const sprocket = 'Pilihan sprocket lini Hitachi Select Parts (HPB) untuk ZX200-5G:\n| `1033091HPB` | SPROCKET | 4.038.114 | Hitachi Select Parts |';
  t(plainCopy(sprocket) === 'Pilihan sprocket lini HPB untuk ZX200-5G:\n| `1033091HPB` | SPROCKET | 4.038.114 | HPB |', 'ZX200-5G: Yg murah, retain PN and price');
  for (const code of ['PS', 'HPA', 'HPB']) {
    t(plainCopy(`Hitachi Selected Parts (${code}) / ${code} (Hitachi Select Parts)`) === `${code} / ${code}`, `literal suffix ${code}`);
  }
  const keep = 'Hitachi Selected Parts\nPS 500 jam. Hitachi ZX200-5G. `1033091HPB`\n| 123HPA | 234HPB | Hitachi Select Parts |';
  t(plainCopy(keep) === keep, 'no inference from ambiguous rows, service interval or category');
  return done();
};
