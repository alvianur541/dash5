type Row = { id: number; category: string; content: string };

function scopedPart(q: string, news: (id: number) => string | undefined, boomOnly: boolean): string | null {
  const positions = new Set(q.match(/\b(?:boom|arm|bucket)\b/g));
  const [position] = positions;
  if (positions.size !== 1 || (boomOnly && position !== 'boom')) return null;
  const left = /\b(?:kiri|lh|left|l)\b/.test(q);
  const right = /\b(?:kanan|rh|right|r)\b/.test(q);
  if ((left && right) || (position !== 'boom' && (left || right))) return null;
  const kit = /\bseal\s*kit(?:nya)?\b/.test(q);
  // Reject unrecognized qualifiers rather than substituting an assembly for a subpart.
  const extra = q.replace(/\bzx(?:200|210(?:lc|mf|f))-5g\b|\b(?:s\/?n|serial(?: number)?)\s*[:#-]?\s*\d+\b/g, '')
    .replace(/\b(?:p\/?n|part(?:\s*(?:number|no))?|nomor|ha?rga?|price|biaya|berapa|apa|dan|untuk|unit|hengli|hydraulic|hidrolik|cyl(?:inder)?|silinder|assy|assembly|boom|arm|bucket|kiri|kanan|lh|rh|left|right|l|r|seal\s*kit)(?:nya)?\b/g, '')
    .replace(/[\s?.,:()]/g, '');
  if (extra || (kit && /\b(?:assy|assembly)\b/.test(q))) return null;
  const ids = position === 'arm' ? [11270] : position === 'bucket' ? [11271]
    : left ? [11269] : right ? [11268] : [11268, 11269];
  const numbers = ids.map(id => {
    const text = news(id);
    const label = id === 11268 ? 'BOOM (R)' : id === 11269 ? 'BOOM (L)' : position.toUpperCase();
    if (!text?.includes(`CYL;${label} `)) return undefined;
    return kit ? text?.match(/^Seal kit \(KIT;SEAL\) Cylinder [^:\n]+: (ZD\d+)\b/m)?.[1]
      : text?.match(/^Assy: (ZD\d+)\s+CYL;/m)?.[1];
  });
  const pn = numbers[0];
  if (!pn || !numbers.every(n => n === pn)) return null;
  const side = left ? ' (L)' : right ? ' (R)' : '';
  return `${kit ? 'Seal kit' : 'Assy'} cylinder ${position}${side} HENGLI: P/N **${pn}**.`;
}

export function variantBulletin(rows: readonly Row[], target: string, question: string, serial?: string): string | null {
  const model = target.trim().toUpperCase();
  if (!/^ZX(?:200|210(?:LC|MF|F))-5G$/.test(model)) return null;
  const q = question.toLowerCase();
  if (q.match(/\bzx\d+[a-z]*(?:-\d+[a-z]*)?\b/g)?.some(m => m.toUpperCase() !== model && m.toUpperCase() !== model.slice(0, -3))) return null;
  const cylinderKit = /\bseal\s*kit\b/.test(q) && /\b(?:arm|boom|bucket)\b/.test(q);
  if ((!cylinderKit && !/\b(?:cyl(?:inder)?|silinder|hengli|kyb)(?:nya)?\b/.test(q)) || /\b(?:engine|mesin|master|brake|rem|steering)\b/.test(q)) return null;
  if (/\b(?:cara|prosedur|tutorial)\s+(?:ganti|pasang|bongkar|repair|overhaul|melepas|mengganti)\b/.test(q)) return null;
  const price = /\b(?:ha?rga?|price|biaya)(?:nya)?\b/.test(q);
  const parts = price || /\b(?:p\/?n|part(?:\s*(?:number|no))?|nomor part|seal\s*kit|zd\d+)(?:nya)?\b/.test(q);
  const identify = /\b(?:merk|merek|brand|manufacturer|pabrikan|produsen|buatan|jenis|tipe|identifikasi|perubahan|sn break|serial number break)(?:nya)?\b|(?:cylinder|silinder)(?:nya)?\s+(?:apa|mana)\b|hengli.*kyb|kyb.*hengli/.test(q);
  const topic = q.replace(/\bzx\d+\w*-5g\b|\b(?:topik|topic|konteks|unit|sn|serial|number|hydraulic|hidrolik|boom|arm|bucket|cyl(?:inder)?|silinder|hengli|kyb|kalau|kalo|klo|untuk|yang|yg|apa|atau|ini)(?:nya)?\b|s\/n|[\d\W_]/g, '');
  if (!parts && !identify && !/\b(?:silinder|cylinder)\s+(?:boom|arm|bucket)\s+apa\b/.test(q) && (topic || !serial && !/\d{4,}|hengli|kyb/.test(q))) return null;
  if (!parts && /\b(?:bocor|lambat|lemah|drift|turun|rusak|macet|overhaul|penyebab|kenapa|pressure|tekanan|leak|slow)\b/.test(q)) return null;
  const news = (id: number) => rows.find(r => r.id === id && r.category === 'TECHNICAL NEWS')?.content;
  const table = news(11266);
  if (!table) return null;
  const first = question.split('\n')[0].trim();
  const labeled = first.match(/\b(?:s\s*\/?\s*n|serial(?:\s*(?:number|no))?|nomor seri)(?:\b|(?=\d))[\s.:#=-]*(.*)$/i);
  const explicit = labeled?.[1] ?? (/^\d{4,6}\b/.test(first) ? first : undefined);
  const sn = explicit === undefined ? serial?.trim()
    : explicit.match(/^(\d+)(?=$|\s|[?!,.;:)](?:\s|$))(?!\s*(?:[-–—~/]|(?:to|sampai|s\/d)\s+\d))/i)?.[1];
  if (!sn || !/^\d+$/.test(sn)) return `Berapa S/N unit ${model} sesuai nameplate?`;
  const entry = table.split('\n').map(line => line.split('|').map(s => s.trim())).find(([name, range]) => {
    if (name !== model || !/^\d+(?:\s*~\s*\d+)?$/.test(range)) return false;
    const [low, high = low] = range.split('~').map(Number);
    return low <= Number(sn) && Number(sn) <= high;
  });
  const unit = `${model} S/N ${sn}`;
  const boomOnly = model === 'ZX210LC-5G';
  if (entry && entry.slice(2).join('|') !== (boomOnly ? 'Ya|Tidak|Tidak' : 'Ya|Ya|Ya')) return null;
  if (!entry) return `${unit} di luar tabel. Cek stamping cylinder, seal dust dan Part Bulletin terbaru.`;
  const maker = model === 'ZX200-5G' ? 'KYB' : 'HENGLI';
  const scope = boomOnly ? 'Boom: HENGLI; Arm dan Bucket: KYB' : `Boom, Arm dan Bucket: ${maker}`;
  const summary = `${unit} (TN 02/TSD-CE/TN/V/2025, S/N ${entry[1]}): ${scope}.`;
  if (!parts) return summary;
  const item = maker === 'HENGLI' ? scopedPart(q, news, boomOnly) : null;
  const evidence = item ? `${item} Cocokkan stamping cylinder sebelum order.`
    : 'P/N belum terverifikasi. Kirim foto stamping cylinder dan detail komponen, termasuk sisi kiri/kanan untuk Boom.';
  return `${summary}\n\n${evidence}${price ? ' Harga perlu dikonfirmasi setelah P/N cocok.' : ''}`;
}
