const fs = require('fs');
const path = require('path');

process.env.VERTEX_MODEL ||= 'gemini-3.8-flash';
process.env.GOOGLE_CLOUD_PROJECT ||= 'test-project';
process.env.PROMO_UJI ||= 'off';

(async () => {
  const files = fs.globSync('*/*.test.cjs', { cwd: __dirname }).sort();
  let allOk = true;
  for (const f of files) {
    const ok = await require(path.join(__dirname, f))();
    if (ok !== true) { allOk = false; console.log(`GAGAL: ${f}`); }
  }
  console.log(allOk ? 'SEMUA SUITE LOLOS' : 'ADA SUITE GAGAL');
  process.exit(allOk ? 0 : 1);
})();
