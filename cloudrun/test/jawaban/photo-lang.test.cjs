const { generateResponse, runWithDeps, mockDeps, suite, USAGE, langDirective } = require('../helpers.cjs');

const IMG = [{ mimeType: 'image/jpeg', data: '/9j/AAAA' }];
const ANSWER = [[{ text: 'The four codes point to a CAN bus fault.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]];
const HIST_EN = [
  { role: 'user', content: 'Can you explain about anti drift valve' },
  { role: 'assistant', content: 'The anti-drift valve holds the cylinder.' },
];
const hasID = t => /\b(tidak|yang|saya|Pastikan|Kode)\b/.test(t);

async function photo(caption, history, ocr) {
  let body = null;
  const { d } = mockDeps(ANSWER, { generate: ocr });
  const orig = d.stream;
  d.stream = (b, m, cb, o) => { body = body ?? b; return orig(b, m, cb, o); };
  const out = await runWithDeps(d, () => generateResponse('ZX200-5G', 'Alvianur', history, caption, IMG, () => {}));
  const texts = (body?.contents?.at(-1)?.parts ?? []).filter(p => 'text' in p).map(p => p.text);
  return { out, texts, prompt: body?.systemInstruction?.parts[0].text };
}
const reads = codes => async () => ({ candidates: [{ content: { parts: [{ text: codes }] } }] });
const ocrFails = async () => { throw new Error('ocr down'); };

module.exports = async function () {
  const { t, done } = suite('photo: answer follows the caption language');
  const EN = langDirective('en');

  { const { texts, prompt } = await photo('Explain please', [], reads('NONE'));
    t(prompt.includes('# GAMBAR') && !['# PARTS & ', '# FAULT CODE', '# SUMBER EKSTERNAL'].some(h => prompt.includes(h)), 'foto umum hanya memuat instruksi gambar dan aturan inti');
    t(texts.at(-1) === EN, 'EN caption, no codes: English directive is the last part'); }

  {
    let niat = null;
    await photo('bagaimana kondisinya', [], async body => {
      const system = body.systemInstruction.parts[0].text;
      if (system.includes('You read a technician')) niat = body.contents[0].parts;
      const answer = system.includes('TEPAT 2 baris') ? 'PN: NONE\nCOMPONENT: swing motor'
        : system.includes('You read a technician') ? '{"shouldSearch":true,"searchType":"technical","optimizedQuery":"swing motor condition"}' : 'NONE';
      return { candidates: [{ content: { parts: [{ text: answer }] } }] };
    });
    t(niat?.[0]?.inlineData && /bagaimana kondisinya/.test(niat[1].text), 'penyortir membaca foto bersama pertanyaannya');
  }
  { const { texts } = await photo('', HIST_EN, reads('NONE'));
    t(texts.at(-1) === EN, 'no caption in an English session: English directive'); }

  {
    const { prompt } = await photo('how to measure the pressure?', [], async body => {
      const sys = body.systemInstruction.parts[0].text;
      const answer = sys.includes('TEPAT 2 baris') ? 'PN: YA00001400\nCOMPONENT: pilot pump'
        : sys.includes('You read a technician') ? '{"searchType":"technical","optimizedQuery":"pilot pump pressure measurement"}' : 'NONE';
      return { candidates: [{ content: { parts: [{ text: answer }] } }] };
    });
    t(!prompt.includes('# PARTS & '), 'caption pengukuran tetap dijawab dengan manual meski label foto memuat PN');
    const other = await photo('check the KCM 60ZV pump', [], reads('NONE'));
    t(other.out.includes('60ZV') && !other.prompt, 'foto dengan model lain memakai pembatas unit sebelum inferensi');
  }

  { const { texts } = await photo('cek tolong', HIST_EN, reads('NONE'));
    t(!texts.some(x => x.startsWith('[LANGUAGE')), 'ID caption switches back: no English directive'); }

  { const { texts } = await photo('Explain please', [], ocrFails);
    t(texts.at(-1) === EN, 'OCR failure branch: English directive still added'); }

  { const { out } = await photo('Can u check posiible cause of this error', [], reads('13004-02, 13005-02'));
    t(/\*\*ZX200-5G\*\* manual search found no match/.test(out) && !hasID(out), 'English photo reply reports the search outcome for this unit');
    t(out.includes('`13004-02`') && out.includes('`13005-02`'), 'codes kept verbatim in the English reply'); }

  { const { out } = await photo('tolong cek kode ini', [], reads('13004-02'));
    t(/manual \*\*ZX200-5G\*\* belum menemukan/.test(out), 'caption Indonesia membedakan hasil pencarian kosong dari ketersediaan manual'); }

  t(/bahasa Indonesia/.test(langDirective('id')), 'ID directive pins Indonesian even after an English reply in history');
  return done();
};
