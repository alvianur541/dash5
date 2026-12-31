type Evidence = { id: number; category: string; content: string };

const model = /\b(?:ZX\s*\d{2,3}[A-Z]*(?:-\d[A-Z]*)?|\d{2,3}[A-Z]*-5[AG]|ZW\s*\d{3}(?:PL)?|1[45]0PL)\b/gi;
function models(line: string): string[] {
  const expanded = line.replace(/(ZW1[45]0(?:PL)?\s*[,/]\s*)(1[45]0\b)/gi, '$1ZW$2');
  return (expanded.match(model) || []).map(m => m.toUpperCase().replace(/\s/g, '')
    .replace(/^(?=\d.*-5)/, 'ZX').replace(/^(?=\d)/, 'ZW'));
}

const terms: Record<string, string> = {
  rpm: 'speed', kecepatan: 'speed', putaran: 'speed', mesin: 'engine', pompa: 'pump',
  debit: 'flow', aliran: 'flow', uji: 'test', tes: 'test', tekanan: 'pressure', ban: 'tire',
  jadwal: 'schedule', servis: 'maintenance', perawatan: 'maintenance', oli: 'oil', ganti: 'change',
  replace: 'change', hidrolik: 'hydraulic', hidrolis: 'hydraulic', tangki: 'tank', kapasitas: 'capacity',
  keselamatan: 'safety', keamanan: 'safety', simbol: 'symbols', tanda: 'signs', seri: 'serial',
  kedalaman: 'depth', gali: 'digging', penggalian: 'digging', berat: 'weight', bobot: 'weight',
  operasi: 'operating', kombinasi: 'combined', naik: 'raise', lambat: 'slow', silinder: 'cylinder',
  kekencangan: 'sag', kendur: 'sag', kekenduran: 'sag', rantai: 'track', torsi: 'torque',
  penggantian: 'change', ukuran: 'dimensions', dimensi: 'dimensions', bahan: 'fuel', bakar: 'fuel', komponen: 'component', solar: 'fuel',
  lebar: 'width', tinggi: 'height', panjang: 'length', jangkauan: 'reach', skema: 'diagram',
  utama: 'main', spesifikasi: 'specifications', spek: 'specifications', kurang: 'low',
  pengujian: 'test', pengukuran: 'measurement', ukur: 'measurement', penyeimbang: 'counterweight',
  gabungan: 'combined', waktu: 'sec', detik: 'sec', pengaman: 'safety', jadual: 'schedule',
  quantity: 'capacity', volume: 'capacity', peringatan: 'warning', putar: 'rotation',
};
function tokens(text: string) {
  return new Set((text.replace(model, '').toLowerCase().replace(/nya\b/g, '').match(/[a-z]+-\d+|[a-z]+|\d+/g) || [])
    .map(w => terms[w] || w));
}

function tableEvidence(table: string, target: string): string[] {
  const cells = table.startsWith('<')
    ? [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r =>
        [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c =>
          c[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))
    : table.split('\n').filter(l => l.includes('|') && !/^[- |:]+$/.test(l))
        .map(l => l.trimEnd().replace(/^\|\s*(?=.*\|$)|\|$/g, '').split('|').map(c => c.trim()));
  if (cells.some(r => r.some(c => models(c).length && /except|kecuali|other than|not for|exclude|selain|hanya untuk model lain|s\/n/i.test(c)))) return [];
  const hits: string[] = [];
  const header = cells.findIndex(r => r.filter(c => models(c).length).length > 1);
  if (header >= 0) {
    const titles = cells[header];
    const col = titles.findIndex(c => models(c).includes(target));
    if (col < 0 || titles.findIndex(c => models(c).length) !== 1) return [];
    const labels = cells.slice(0, header).flat().filter(c => c && !models(c).length);
    for (const r of cells.slice(header + 1)) {
      if (r.length !== titles.length || models(r.join(' ')).length || !r[col]) continue;
      hits.push(`${r[0]} | ${r[col]}`);
    }
    return hits.length ? [[...labels, target, ...hits].join('\n')] : [];
  }
  const first = cells[0] || [];
  if (/^(model|category item)$/i.test(first[0]) && models(first.join(' ')).includes(target)
      && cells.slice(1).every(r => !models(r.join(' ')).length)) {
    return [[target, ...cells.slice(1).map(r => r.join(' | '))].join('\n')];
  }
  const labels = cells[0]?.join(' | ') || '';
  const span = table.match(/<td\s+rowspan="(\d+)"[^>]*>([^<]+)<\/td>/i);
  for (const [i, r] of cells.entries()) {
    const index = r.findIndex(c => models(c).includes(target));
    if (index < 0 || !r.slice(index + 1).some(v => /[a-z0-9]/i.test(v)) || r.some((c,j) => j !== index && models(c).length)) continue;
    const fields = r.slice();
    fields[index] = target;
    if (span && i > 1 && i <= Number(span[1]) && r.length + 1 === cells[0].length) fields.unshift(span[2]);
    hits.push((models(labels).length ? '' : labels + '\n') + fields.join(' | '));
  }
  return hits;
}

function sections(row: Evidence, target: string, serial?: string): string[] {
  const category = row.category.toUpperCase();
  if (category === 'CPM') {
    const unit = row.content.match(/^Unit Model\s*:\s*(\S+)/im)?.[1];
    if (target !== 'ZX110-5G' || unit !== target) return [];
    return [row.content.replace(/^Model:.*$|→.*Supabase Model:.*$/gim, '')];
  }
  if (!/^(WORKSHOP MANUAL|TECHNICAL MANUAL|OPERATIONAL PRINCIPLE|TROUBLESHOOTING|OPERATOR MANUAL|BROSUR MANUAL|CIRCUIT DIAGRAM)$/.test(category)) return [];
  const scope = row.content.match(/^Berlaku\s*:\s*(.+)/im)?.[1] || '';
  if (/^(?!Berlaku|Document:).*?(?:lihat kolom|pakai nilai|gunakan nilai|use (?:the )?values? (?:of|for))/im.test(row.content)) return [];
  const body = row.content.replace(/^(?:Model|Kategori|Document(?: Type)?|Berlaku|Bab|Halaman|Search|\[Source)\s*:.*$/gim, '')
    .replace(/^.*(?:lihat kolom|pakai nilai|gunakan nilai|gunakan untuk pertanyaan).*$/gim, '').trim();
  const result: string[] = [];
  if (category === 'CIRCUIT DIAGRAM') {
    const sheet = body.match(/^Sumber:\s*(.+?halaman \d+) \(berlaku ([^;)]+)/im);
    if (!sheet || !models(sheet[2]).includes(target)) return [];
    const details = body.slice((sheet.index ?? 0) + sheet[0].length).split('\n').slice(1).join('\n').trim();
    return !details || models(details).length ? [] : [`${target}: ${sheet[1]}\n${details}`];
  }
  if (category === 'OPERATOR MANUAL') {
    const limit = scope.match(/S\/N\s+(?:(Z[WX]\S+)\s+)?(\d+)\s*(?:ke atas|and up|[-–]\s*(\d+))/i);
    if (limit && (!limit[1] || limit[1] === target)) {
      if (!serial || !/^\d+$/.test(serial) || Number(serial) < Number(limit[2]) || (limit[3] && Number(serial) > Number(limit[3]))) return [];
    }
    const intro = body.match(/^(?:Section|Chapter|Topic):.+/gim)?.join(' ') || '';
    const prose = body.replace(/^(Section|Chapter|Topic):.*$/gim, '').trim();
    const applicable = scope.replace(/\(manual yang sama juga untuk ([^;]+);.*/i, ', $1').split(/[;(]/)[0];
    // Only continuous shared prose; missing table columns and split pages are not evidence.
    if (models(applicable).includes(target) && !models(body).length && /^## |^•/.test(prose)
        && !/\||<table|\[Tabel\]|bagian \d|S\/N|serial no|specifications/i.test(body)) {
      result.push(...prose.split(/\n(?=## )/).filter(p => p.includes('\n')));
    }
    if (/serial\s+no/i.test(intro)) {
      for (const match of body.matchAll(/^(ZX\S+)\s+(\d+)\s+and up/gim)) {
        if (match[1] === target && (!serial || (/^\d+$/.test(serial) && Number(serial) >= Number(match[2])))) {
          result.push(`Serial No. ${match[0]}`);
        }
      }
    }
  }
  const rest = body.replace(/<table\b[^>]*>[\s\S]*?<\/table>|\[Tabel\][\s\S]*?\[\/Tabel\]|(?:^[^|\n]*\|[^\n]*\n)+^[^|\n]*\|[^\n]*/gim,
    (table: string, offset: number) => {
      const before = body.slice(0, offset).trim().split('\n');
      const caption = before.at(-1) || '';
      const heading = before.reverse().find(l => /^## /.test(l));
      const topic = category === 'OPERATOR MANUAL' && heading && !models(heading).length ? heading + '\n' : '';
      for (const part of tableEvidence(table, target)) {
        result.push(topic + (!models(caption).length && caption.length < 260 ? caption + '\n' : '') + part);
      }
      return '\n';
    });
  const lines = rest.split('\n');
  for (const [i, line] of lines.entries()) {
    const [units, value] = line.split(':');
    if (!value || !/^\s*\d/.test(value) || !models(units).includes(target)) continue;
    if (units.replace(model, '').replace(/[\s,/>*-]/g, '') || models(value).length || line.split(':').length !== 2) continue;
    let start = i;
    while (start && models(lines[start - 1]).length) start--;
    const label = lines[start - 1] || '';
    const headings = lines.slice(0, start).filter(l => /^### /.test(l) && !models(l).length).slice(-2);
    if (/except|kecuali|other than|not for/i.test(label)) continue;
    const context = label.includes('Specified Engine Speed')
      ? [lines.find(l => /Component Test/i.test(l)), ...lines.slice(Math.max(0, start - 5), start)].join('\n')
      : label;
    result.push([...headings, context, `${target}:${value}`].join('\n'));
  }
  return result;
}

export function selectVariantEvidence(rows: readonly Evidence[], target: string, question: string, serial?: string): Evidence[] {
  target = target.toUpperCase().replace(/\s/g, '');
  const stop = /^(?:berapa|nomor|apa|itu|ini|untuk|di|dari|ke|dan|atau|dengan|pada|yang|yg|kalau|kalo|klo|cara|bagaimana|gimana|tolong|jelaskan|nilai|standar|standard|unit|model|manual|operator|workshop|technical|hitachi|saja|ya|kok|dong|terus|lagi|lanjut|bagian|data|interval|the|of|for|is|what|how|and|a|in|on|to|at|jam|hours|meter|liter|kg|mm|mpa|kpa|bar|\d+)$/;
  const query = [...tokens(question)].filter(w => !stop.test(w));
  if (!query.length) return [];
  const ranked = rows.flatMap(row => {
    if (/^circuit diagram$/i.test(row.category) && !query.some(w => /^(diagram|circuit|wiring|rangkaian)$/.test(w))) return [];
    const hits = sections(row, target, serial).flatMap(content => {
      if (models(content).some(m => m !== target) || content.length > 6000) return [];
      const words = tokens(content);
      const title = tokens(content.split('\n')[0]);
      const matched = query.filter(w => words.has(w));
      const strong = matched.filter(w => title.has(w)).length;
      if (matched.length < Math.min(query.length, 2) || matched.length * 2 < query.length) return [];
      if (query.some(w => /^(?:[a-z]-\d+|diagram|tire|counterweight|cpm|serial|capacity|pressure|torque|ns|qc|component)$/.test(w) && !words.has(w))) return [];
      const scoped = models(content).includes(target);
      if (!scoped) {
        const intro = tokens(content.slice(0, 180));
        if (!strong && !matched.every(w => intro.has(w))) return [];
        if (strong && query.some(w => /^(engine|hydraulic|pressure|pump|fuel|torque|pilot|filter|oil|capacity|change)$/.test(w) && !title.has(w))) return [];
      }
      return [{ content, score: matched.length * 5 + strong + (scoped ? 3 : 0) + (title.has('measurement') ? 2 : 0) }];
    }).sort((a,b) => b.score - a.score);
    return hits.length ? [{ row: { ...row, content: hits[0].content.trim() }, score: hits[0].score }] : [];
  }).sort((a,b) => b.score - a.score);
  const seen = new Set<string>();
  return ranked.filter(({row, score}) => {
    if (score < ranked[0].score - 3 || seen.has(row.content)) return false;
    seen.add(row.content);
    return true;
  }).slice(0, 5).map(hit => hit.row);
}
