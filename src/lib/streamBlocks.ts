const PAGAR_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const LANJUTAN_RE = /^(?:\s|[-+*](?:\s|$)|\d{1,9}(?:$|[.)](?:\s|$))|\[[^\]]+\]:)/;

export function splitBlocks(md: string): string[] {
  const out: string[] = [];
  let mulai = 0;
  let posisi = 0;
  let kosong = false;
  let pagar = '';
  for (const baris of md.split('\n')) {
    const awal = posisi;
    posisi += baris.length + 1;
    if (!pagar && !baris.trim()) { kosong = true; continue; }
    if (!pagar && kosong && awal > mulai && !LANJUTAN_RE.test(baris)) {
      const isi = md.slice(mulai, awal).trimEnd();
      if (isi) out.push(isi);
      mulai = awal;
    }
    kosong = false;
    const tanda = PAGAR_RE.exec(baris);
    if (!tanda) continue;
    if (!pagar) pagar = tanda[1];
    else if (tanda[1].startsWith(pagar) && !tanda[2].trim()) pagar = '';
  }
  const sisa = md.slice(mulai).trimEnd();
  if (sisa) out.push(sisa);
  return out;
}
