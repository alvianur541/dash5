const { isMultiAspectQuery, decomposeAspects, guardMeasurements, auditMeasurements, findComponentWeight, weightComponent, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

function fakeSupabase(rows, calls = []) {
  const q = {
    select() { return q; },
    contains(col, v) { calls.push(['contains', col, v]); return q; },
    ilike(col, v) { calls.push(['ilike', col, v]); return q; },
    in() { return q; }, filter() { return q; }, order() { return q; },
    limit() { return q; },
    then(resolve) { return Promise.resolve({ data: rows, error: null }).then(resolve); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

const MOTOR = { content: 'Section: SWING MOTOR - DISASSEMBLY\nModel: ZX200-5G\nKategori: WORKSHOP MANUAL\nd IMPORTANT: Do not damage the mating surfaces CAUTION: The swing motor assembly weight: 48 when separating valve plate (21) from valve kg (110 lb) casing (28)' };
const DEVICE = { content: 'Section: SWING DEVICE - REMOVAL & INSTALLATION\nModel: ZX200-5G\nKategori: WORKSHOP MANUAL\nCAUTION: Swing device (5) weight: 220 kg (490 lb)' };
const LEAK = { content: 'Section: MACHINE TEST - SWING MOTOR LEAKAGE\nModel: ZX200-5G\n2. Load the bucket with a weight equivalent to the weight standard' };

module.exports = async function () {
  const { t, done } = suite('berat komponen: baris CAUTION weight dicari literal');

  t(weightComponent('berat swing motor') === 'swing motor', '"berat swing motor" -> swing motor');
  t(weightComponent('berapa berat travel device zx200') === 'travel device', 'nama unit & "berapa" dibuang');
  t(weightComponent('swing motor beratnya berapa kg') === 'swing motor', 'komponen sebelum kata "beratnya"');
  t(weightComponent('berat pompa hidrolik') === 'pump hidrolik', 'pompa -> pump');
  t(weightComponent('unit tidak bisa swing') === null, 'tanpa kata berat -> null');

  {
    const broken = { model: 'ZX200-5G', source: 'WORKSHOP MANUAL', section: 'SWING MOTOR - DISASSEMBLY',
      content: 'CAUTION: The swing motor assembly weight: 48\nwhen separating valve plate (21) from valve\nkg (110 lb)' };
    const guard = guardMeasurements([broken, DEVICE], broken.model, 'Berapa berat swing motor dan harganya','id');
    t(guard('Berat swing motor 48 kg').withheld === 0 && guard('Berat swing motor 220 kg').withheld === 1, 'recover split kg with matching lb, keep parent assembly separate');
    t(auditMeasurements('Berat swing motor 48 kg',[broken],broken.model).supported === 1,'audit agrees with the guarded motor weight');
    t(guardMeasurements([{...broken,content:broken.content.replace('110 lb','490 lb')}],broken.model,'','id')('48 kg').withheld === 1,'inconsistent imperial value cannot repair a broken row');
    for (const q of ['Berat swing motor dn hargany','Berapa berat swing motor dan harganya']) {
      t(isMultiAspectQuery(q) && (await decomposeAspects(q)).join('|') === 'swing motor weight|swing motor price', 'split weight and price: '+q);
      t(weightComponent(q)==='swing motor','weight ignores price clause');
    }
    const calls = [];
    const { d } = mockDeps([[]], { supabase: fakeSupabase([LEAK, DEVICE, MOTOR], calls) });
    const r = await runWithDeps(d, () => findComponentWeight('ZX200-5G', 'berat swing motor', DEVICE.content));
    t(r === MOTOR.content, 'chunk SWING MOTOR - DISASSEMBLY (48 kg) ikut, bukan uji kebocoran');
    t(calls.some(c => c[0] === 'ilike' && c[2] === '%swing%motor%weight%'), 'pencarian literal swing…motor…weight');
    t(calls.some(c => c[0] === 'contains' && c[2].Model === 'ZX200-5G'), 'difilter per unit');
    const dup = await runWithDeps(d, () => findComponentWeight('ZX200-5G', 'berat swing motor', MOTOR.content));
    t(dup === null, 'chunk yang sudah ada di konteks tidak digandakan');
    const none = await runWithDeps(d, () => findComponentWeight('ZX200-5G', 'cara buang angin swing motor', ''));
    t(none === null, 'bukan pertanyaan berat -> tidak menambah apa-apa');
  }

  {
    const { generateResponseStream, USAGE } = require('../helpers.cjs');
    const catalog = { metadata: { Model: 'ZX200-5G', Kategori: 'PARTS CATALOG' }, content: 'Section: SWING DEVICE\nModel: ZX200-5G\nKategori: PARTS CATALOG\n00 | 4610138 | MOTOR;OIL | qty:-\n02 | 9260804 | SWING-DEVICE | qty:1' };
    const motor = { content: MOTOR.content.replace('48 when', '48\nwhen').replace('valve kg', 'valve\nkg') };
    const prices = [];
    const response = 'Berat swing motor 48 kg.\n\n| Part Number | Nama Part | Harga |\n| --- | --- | --- |\n| 4610138 | MOTOR;OIL | Rp 123.456 |';
    const { d } = mockDeps([[{text:response, usageMetadata:USAGE, finishReason:'STOP'}]], {
      supabase: fakeSupabase([DEVICE, motor, catalog]), embed: async () => [0.1],
      webPrice: async pn => { prices.push(pn); return [{pn,nama:'MOTOR;OIL',harga:'Rp 123.456'}]; },
    });
    let prompt = '', streamed = '';
    const orig = d.stream;
    d.stream = (body,...args) => { prompt = JSON.stringify(body.contents); return orig(body,...args); };
    const answer = await runWithDeps(d, () => generateResponseStream('ZX200-5G','',[],'Berapa berat swing motor dan harganya',s=>streamed+=s));
    t(prompt.includes('48 kg') && prompt.includes('4610138') && prices.join(',')==='4610138','combined query fetches motor weight and prices only the actual motor');
    t([streamed,answer].every(s=>s.includes('48 kg') && s.includes('4610138') && !s.includes('belum terverifikasi')), 'source weight and PN survive stream and final checks');
  }

  return done();
};
