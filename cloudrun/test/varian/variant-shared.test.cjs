const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

module.exports = async function testSharedManual() {
  const { outputFiles } = buildSync({ stdin: { resolveDir: __dirname, contents: `
    export * from '../../src/variant';
    export { variantSections } from '../../src/variant/sections';
    export { foreignModelTemplate } from '../../src/templates';` },
    bundle: true, platform: 'node', format: 'cjs', write: false });
  const mod = { exports: {} };
  new Function('module', 'require', outputFiles[0].text)(mod, require);
  const { sharedManual, folderQuestion, withFolderName, homeUnit, variantSections, foreignModelTemplate } = mod.exports;
  const main = 'ZX200-5G', small = 'ZX138MF-5G';
  const user = content => ({ role: 'user', content });
  const targets = (folder, q, ...prior) => sharedManual(folder, q, prior.map(user))?.targets;

  for (const [folder, q, name] of [[main, 'ZX210F-5G swing lemah', 'ZX210F-5G'], [main, '210mf overheat', 'ZX210MF-5G'], [main, 'ZX210 boom drift', 'ZX210-5G'],
    [main, 'zx200lc berat', 'ZX200LC-5G'], [main, 'zaxis 210 F boom drift', 'ZX210F-5G'], [small, 'zx110 tekanan pilot', 'ZX110MF-5G'], [small, 'ZX130-5G swing', 'ZX130-5G'], ['ZW140', 'ZW140PL rem', 'ZW140PL']])
    assert.deepEqual(targets(folder, q), [name], q);
  for (const [folder, q] of [[main, 'ZX200 swing'], [main, 'swing lemah'], [main, 'ZX210F-6 engine'], [main, 'ZX210F / PC200'], [main, 'PC200 engine'], [main, 'ZX110MF pilot'],
    [small, 'CPM ZX110'], [small, 'ZX110 non-MF filter'], [small, 'ZX210F engine'], ['KCM 60ZV', 'zx210f'], ['ZX48U-5A', 'ZX55U swing'], ['ZW140', 'ZW150 rem']])
    assert.equal(sharedManual(folder, q, []), null, q);

  assert.deepEqual(targets(main, 'tekanan pilot berapa', '210F boom lambat', 'sudah dicek normal'), ['ZX210F-5G']);
  assert.equal(targets(main, 'tekanan pilot berapa', '210F boom lambat', 'kalau zx200 berapa'), undefined);
  assert.equal(targets(main, 'tekanan pilot berapa', 'apa beda zx200 dengan zx210F'), undefined);
  assert.equal(targets(main, 'ganti unit', '210F boom lambat'), undefined);
  const repeated = sharedManual(main, 'Yg -5G', [user('Perbedaan unit ini dengan kelas zx210F')]);
  assert.deepEqual([repeated.targets, repeated.compare, repeated.restate], [['ZX210F-5G'], true, 'Perbedaan unit ini dengan kelas zx210F']);

  for (const q of ['Perbedaan unit ini dengan kelas zx210', 'apa bedanya zx200 sama zx210mf', 'bandingkan ZX210F dan ZX210MF', 'zx200 vs zx210f'])
    assert.equal(sharedManual(main, q, [])?.compare, true, q);
  for (const q of ['ZX210F swing beda kecepatan kiri dan kanan', 'ZX210F boom lambat']) assert.equal(sharedManual(main, q, []).compare, false, q);

  assert.equal(folderQuestion(main, 'cara ganti swing motor ZX210F'), 'cara ganti swing motor ZX200-5G');
  assert.equal(folderQuestion(main, 'bedanya tekanan relief ZX200-5G dengan ZX210F'), 'tekanan relief');
  assert.match(folderQuestion(main, 'Perbedaan unit ini dengan kelas zx210F'), /spesifikasi unit/);
  assert.equal(withFolderName(main, 'Perbedaan unit ini dengan zx210F'), 'Perbedaan unit ini dengan ZX200-5G');
  for (const q of ['ZX200 swing lemah', 'PC200 engine', 'boom drift']) assert.equal(folderQuestion(main, q), q);

  assert.deepEqual(['ZX210F', 'ZX110MF-5G', 'PC200', 'ZX200-5G', 'ZX210F-6'].map(homeUnit), [main, small, null, null, null]);
  assert.match(foreignModelTemplate('ZX210F', small), /Ganti dulu unitnya ke ZX200-5G/);
  assert.match(foreignModelTemplate('ZX210F', small, 'en'), /Switch the unit to ZX200-5G/);

  const row = (id, content, Kategori = 'TECHNICAL MANUAL') => ({ id, content, metadata: { Model: small, Kategori } });
  const page = '# SECTION 4 TEST\n## Group 2 Standard\n';
  const rows = [
    row(10, `${page}### Standard Table (ZX130-5G, ZX138MF-5G)\n<table><tr><td>Swing Speed</td>\n<td>13.3</td></tr></table>`),
    row(11, `${page}<table><tr><td>Travel Speed Fast</td>\n<td>8.3</td></tr></table>`),
    row(12, `${page}### Standard Table (ZX110MF-5G)\n<table><tr><td>Swing Speed</td>\n<td>14.1</td></tr></table>`),
    row(13, `${page}<table><tr><td>Travel Speed Fast</td>\n<td>8.7</td></tr></table>\n### Torque Curve\nTravel Speed 99`),
    row(14, '# SECTION 5 TROUBLESHOOTING\n## Group 6 Diagnosis\nTravel speed slow 77'),
    row(30, '## Specifications\nZX110MF-5G\nTravel speed | 4.2', 'OPERATOR MANUAL'),
    row(31, '## Specifications\nZX138MF-5G\nTravel speed | 5.5', 'OPERATOR MANUAL'),
  ];
  const pick = (target, question, ids) => {
    const documents = ids.map(id => ({ document_id: id, content: rows.find(r => r.id === id).content }));
    return variantSections(documents.map(d => d.content).join('\n\n'), documents, rows, small, target, question);
  };
  const travel = pick('ZX110MF-5G', 'travel speed fast', [11, 14]);
  assert.match(travel.own, /Travel Speed Fast \| 8\.7/);
  assert.match(travel.own, /4\.2/);
  assert.doesNotMatch(travel.own, /8\.3|5\.5|99|77/);
  assert.equal(travel.content.match(/bukan ZX110MF-5G\]/g).length, 1);
  assert.match(travel.content, /\[Potongan ini untuk ZX130-5G, ZX138MF-5G, bukan ZX110MF-5G\]\n# SECTION 4/);
  const other = pick('ZX130-5G', 'travel speed fast', [11, 13]);
  assert.equal(other.own, '');
  assert.match(other.content, /untuk ZX110MF-5G, bukan ZX130-5G/);
  assert.deepEqual(pick('ZX110MF-5G', 'warna cat', [14]), { content: rows[4].content, own: '' });
  console.log('shared manual OK');
  return true;
};
if (require.main === module) module.exports();
