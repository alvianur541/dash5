const MAU_SPEK_RE = /(specification|spec|operating weight|ground pressure|working range|dimension|digging force|lifting capacit|bucket capacit|engine power|brochure|brosur|feature|advantage)/i;
const ANGKA_RE = /\d+(\.\d+)?\s*(MPa|kPa|kgf|bar|psi|N·m|L\/min|min-1|rpm|mm|cm3|kg|°C|Ah|V|Ω|kW|m3)/;
const STANDAR_RE = /(performance standard|allowable limit|nominal value|reference value|standard value|service limit)/i;
const SEKSI_SPEK_RE = /^(?:Section|Chapter):\s*(?:BROSUR - Technical Specifications|SPECIFICATIONS|GENERAL - SPECIFICATIONS|PRODUCT OVERVIEW|OPERATING WEIGHT|MACHINE DIMENSIONS|WORKING RANGES|ENGINE SPECIFICATIONS|HYDRAULIC SYSTEM SPECIFICATIONS)/i;
const PANDUAN_MESIN_RE = /^Section:\s*GENERAL INFORMATION - (?:REPAIR INSTRUCTIONS|WORKSHOP MANUAL USAGE)/i;
const VARIAN_ZX200_RE = /\nTopic:[^\n]*(?:ZX210K|ZX330|ZX350)/i;
const SELEBARAN = new Set(['BROSUR MANUAL', 'SALES MANUAL']);

function peringkatKata(baris, { p_terms: istilah, p_filter: saring, p_numeric: angka = false, p_match_count: batas = 6 }) {
  const mauSpek = istilah.some(t => MAU_SPEK_RE.test(t));
  const kata = [...new Set(istilah.filter(Boolean).map(t => t.toLowerCase()))];
  const syarat = Object.entries(saring);
  const dinilai = [];
  for (const b of baris) {
    if (!syarat.every(([k, v]) => b.metadata?.[k] === v)) continue;
    let kena = 0, frasa = 0;
    for (const t of kata) if (b.kecil.includes(t)) { kena++; if (t.includes(' ')) frasa++; }
    if (!kena) continue;
    const kategori = b.metadata?.Kategori;
    let skor = kena * 3 + frasa * 5;
    if (angka && (b.berangka ??= ANGKA_RE.test(b.content))) skor += 5;
    b.standar ??= STANDAR_RE.test(b.content);
    if (b.standar) skor += angka ? 4 : 2;
    if (mauSpek && SEKSI_SPEK_RE.test(b.content)) skor += 5;
    if (mauSpek && kategori === 'ENGINE MANUAL' && PANDUAN_MESIN_RE.test(b.content)) skor -= 4;
    if (b.metadata?.Model === 'ZX200-5G' && VARIAN_ZX200_RE.test(b.content)) skor -= 6;
    if (!mauSpek && SELEBARAN.has(kategori)) skor -= 4;
    if (skor > 0) dinilai.push({ b, skor });
  }
  return dinilai.sort((x, y) => y.skor - x.skor || x.b.id - y.b.id).slice(0, batas)
    .map(({ b, skor }) => ({ id: b.id, content: b.content, metadata: b.metadata, score: skor }));
}

module.exports = { peringkatKata };
