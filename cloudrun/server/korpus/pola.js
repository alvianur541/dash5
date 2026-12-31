const REGEX_ASING_RE = /\\[mMyYAZ<>]|\[\[?[.=]|\(\?[=!<bceimnpqstwx]|\*\*\*|\[\[?:(?!blank:)/;

function polaRegex(sumber) {
  if (REGEX_ASING_RE.test(sumber)) return null;
  try { return new RegExp(sumber.replace(/\[:blank:\]/g, ' \\t'), 'is'); } catch { return null; }
}

function potongLike(pola) {
  const segmen = [''];
  for (let i = 0; i < pola.length; i++) {
    const c = pola[i];
    if (c === '\\') {
      if (++i >= pola.length) return null;
      segmen[segmen.length - 1] += pola[i];
    } else if (c === '%') segmen.push('');
    else if (c === '_') return null;
    else segmen[segmen.length - 1] += c;
  }
  return segmen;
}

function cocokLike(pola, abaikanBesarKecil) {
  const segmen = potongLike(pola.replace(/\*/g, '%'));
  if (!segmen) return null;
  const s = abaikanBesarKecil ? segmen.map(x => x.toLowerCase()) : segmen;
  const awal = s[0], akhir = s[s.length - 1], tengah = s.slice(1, -1).filter(Boolean);
  if (s.length === 1) return teks => teks === awal;
  return teks => {
    if (!teks.startsWith(awal)) return false;
    let dari = awal.length;
    for (const t of tengah) {
      const i = teks.indexOf(t, dari);
      if (i < 0) return false;
      dari = i + t.length;
    }
    return teks.length - akhir.length >= dari && teks.endsWith(akhir);
  };
}

function bacaNilai(teks, i) {
  if (teks[i] === '"') {
    let isi = '', k = i + 1;
    while (k < teks.length && teks[k] !== '"') {
      if (teks[k] === '\\') k++;
      isi += teks[k++] ?? '';
    }
    if (teks[k] !== '"') return null;
    const lanjut = teks[k + 1];
    if (lanjut === undefined || lanjut === ',' || lanjut === ')') return { isi, akhir: k + 1 };
  }
  let k = i;
  while (k < teks.length && teks[k] !== ',' && teks[k] !== ')') k++;
  return { isi: teks.slice(i, k), akhir: k };
}

function bacaDaftar(teks) {
  if (!teks.startsWith('(') || !teks.endsWith(')')) return null;
  const hasil = [];
  let i = 1;
  while (i < teks.length) {
    const v = bacaNilai(teks, i);
    if (!v) return null;
    hasil.push(v.isi);
    if (teks[v.akhir] === ')') return v.akhir === teks.length - 1 ? hasil : null;
    i = v.akhir + 1;
  }
  return null;
}

function bacaAtau(teks) {
  if (!teks.startsWith('(') || !teks.endsWith(')')) return null;
  const hasil = [];
  let i = 1;
  while (i < teks.length) {
    const kepala = /^([a-z_]+)\.(ilike|like|imatch|eq)\./.exec(teks.slice(i, i + 60));
    if (!kepala) return null;
    const v = bacaNilai(teks, i + kepala[0].length);
    if (!v) return null;
    hasil.push({ kolom: kepala[1], operator: kepala[2], nilai: v.isi });
    if (teks[v.akhir] === ')') return v.akhir === teks.length - 1 ? hasil : null;
    i = v.akhir + 1;
  }
  return null;
}

module.exports = { bacaAtau, bacaDaftar, cocokLike, polaRegex };
