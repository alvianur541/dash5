import type { Message, UnitModel } from './types';
import type { Lang } from './templates';
import { readChoices } from './choices';

export const clarifyPolicy = `
Jika beberapa posisi, varian atau kondisi uji memberi jawaban berbeda dan riwayat/foto belum membedakan, tanyakan satu pembeda SEBELUM memberi PN, harga, nilai atau prosedur. Jangan campur kandidat. Bila ada 2–4 alternatif didukung data unit aktif, balas HANYA "Klarifikasi: <pertanyaan>?" lalu tiap opsi pada baris "- <permintaan mandiri singkat dengan komponen dan tujuan>" (Inggris: Clarification:). Tanpa markup, angka harga atau PN. Bila tidak ada opsi pasti, minta satu detail secara bebas. Jangan ulangi pilihan yang dijawab; pakai hanya varian terpilih, jangan substitusi model lain. Jika jelas, PN/kode spesifik atau minta semua, langsung jawab. PN atau harga satu part yang hanya beda rentang S/N, merek atau ukuran: JANGAN bertanya dulu; tampilkan semua varian dalam satu tabel dengan rentang S/N di Keterangan, S/N unit boleh ditanya sesudahnya. Keluhan/gejala, cara kerja dan hasil ukur JANGAN dijawab dengan format Klarifikasi: keluhan dijawab dengan semua langkah cek yang ada di data, lalu satu pertanyaan pembeda ditaruh di kalimat terakhir.`;

export function selectedRequest(text: string, history: Message[]) {
  const last = history.at(-1);
  if (last?.role !== 'assistant') return text;
  const number = /^(?:pilihan |nomor |option |yang )?([1-4])\.?$/i.exec(text);
  return number ? readChoices(last.content)?.options[Number(number[1]) - 1] ?? text : text;
}

export function choiceText(lang: Lang, question: string, options: string[]) {
  return `${lang === 'en' ? 'Clarification' : 'Klarifikasi'}: ${question}\n\n${options.map(s => '- ' + s).join('\n')}`;
}

export function componentQuestion(text: string, model: UnitModel, lang: Lang, history: Message[]) {
  const raw = text.toLowerCase().replace(model.toLowerCase(), ' ');
  if (!/\b(?:harga\w*|hrg\w*|price|cost|how much|pn|part number|nomor part|no part|beli|butuh|perlu)\b/.test(raw)) return null;
  const item = raw.replace(/\b(?:ya|yah|dong|donk|pak|mas|bang|bos|boss|min|gan|kak|nih|nya|punya|boleh|bisa|mohon|info|coba|bantu|tanya|minta|di|pada|saya|aku|mau|perlu|butuh|beli|tolong|cek|cari|carikan|untuk|unit|berapa|brp|brapa|brpa|harga\w*|hrg\w*|dan|pn|part number|nomor part|no part|please|i|need|want|the|how much|is|and|price|cost|of|for)\b|[?,.!]/g, ' ').trim().replace(/\s+/g, ' ');
  const en = lang === 'en';
  const price = /\b(?:harga\w*|hrg\w*|price|cost|how much|beli)\b/.test(raw);
  const prefix = price ? (en ? 'Part number and price for ' : 'PN dan harga ') : (en ? 'Part number for ' : 'Part number ');
  const ask = (question: string, parts: string[]) => choiceText(lang, question, parts.map(s => prefix + s));
  const lastUser = [...history].reverse().find(m => m.role === 'user')?.content ?? '';
  if (/^(?:pin (?:bucket|buket)|(?:bucket|buket) pin)$/.test(item)) {
    if (/\b(?:pin|bucket|buket)\b/i.test(lastUser) && /\b(?:arm|link|kuku|tooth|gigi|teeth|joint|lock)\b/i.test(lastUser)) return null;
    const pivot = model.startsWith('ZX') ? 'arm' : 'lift arm';
    return en ? ask('Which bucket pin do you need?', [`${pivot} to bucket pin`, 'link to bucket pin', 'bucket tooth locking pin'])
      : ask('Pin bucket di posisi mana yang Anda perlukan?', [`pin sambungan ${pivot} ke bucket`, 'pin sambungan link ke bucket', 'pin pengunci kuku bucket']);
  }
  if (/^(?:filter|saringan)$/.test(item) && !/filter|saringan/i.test(lastUser)) {
    return en ? ask('Which filter do you need?', ['engine oil filter', 'fuel filter', 'air filter', 'hydraulic filter'])
      : ask('Filter untuk sistem yang mana?', ['filter oli mesin', 'filter bahan bakar', 'filter udara', 'filter hidrolik']);
  }
  if (/^(?:seal kit|kit seal)$/.test(item) && !/seal|cylinder|silinder/i.test(lastUser)) {
    const lift = model.startsWith('ZX') ? 'boom' : 'lift';
    return en ? ask('Which component needs a seal kit?', [`${lift} cylinder seal kit`, 'bucket cylinder seal kit', 'main pump seal kit'])
      : ask('Seal kit untuk komponen yang mana?', [`seal kit ${lift} cylinder`, 'seal kit bucket cylinder', 'seal kit main pump']);
  }
  return null;
}
