import { UNIT_MODELS } from './types';
import { outOfScope } from './scope';
import { homeUnit } from './variant';

export type Lang = 'id' | 'en';

const EN_RE = /\b(what|who|whose|how|why|when|where|which|could|would|should|do|does|did|is|are|was|were|please|tell|explain|show|about|the|and|for|i|i[’']m|i[’']ve|i[’']ll|i[’']d|am|it|it[’']s|its|my|this|that|these|have|has|had|been|not|still|so|you|your|we|they|with|to|of|but|if|there|already|using|checked|need|want|will|english)\b/gi;
const ID_RE = /\b(cek(?:kan|in)|cari(?:kan|in)?|tampil(?:kan|in)|kirim(?:kan|in)?|harga(?:nya|ny)?|berat(?:nya|ny)?|enggak|apa|siapa|kenapa|mengapa|gimana|bagaimana|kapan|dimana|yang|itu|ini|nggak|ngga|tidak|bisa|tolong|kamu|aku|saya|untuk|dari|dengan|kalau|sudah|belum|saat|pakai|pake|ganti|masih|udah|gak|enggak|aja|dong|nih|sih|kok|ada|mau|coba|cek|harus|lagi|juga|atau|kalo|klo|dan|berapa|brp|pada|di|ke|semua|hasil|jika|jadi|terus|tapi|karena|nilai|apakah|mana|nya|kadang|terkadang|sering|selalu|ketika|setelah|sesudah|sebelum|sedang|kabel|mesin|nyala|mati|hidup|putus|bocor|lambat|lemah|tekanan|unitnya|seperti|sama)\b/gi;

const hitung = (re: RegExp, t: string) => t.match(re)?.length ?? 0;

export function detectLang(text: string): Lang | null {
  const t = text.replace(/\bthanks?\s*(?:you|u)\b/gi, ' ').replace(/\bCAN\b/g, ' ');
  const id = hitung(ID_RE, t);
  const en = hitung(EN_RE, t);
  if (id > en) return 'id';
  if (en > id) return 'en';
  return null;
}

export function sessionLang(current: string, history: { role: string; content: string }[] = [], hint?: Lang | null): Lang {
  if (hint) return hint;
  const now = detectLang(current);
  if (now) return now;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.role !== 'user' || !h.content) continue;
    const prev = detectLang(h.content);
    if (prev) return prev;
  }
  return 'id';
}

function pick<T>(lang: Lang, opts: { id: T; en: T }): T {
  return opts[lang];
}

export function langDirective(lang: Lang): string {
  return pick(lang, {
    id: '[BAHASA: Teknisi menulis dalam bahasa Indonesia. Narasi, kata kerja, dan penjelasan dalam bahasa Indonesia. SEMUA heading ditulis sebagai judul teknis English (Possible Causes, Preparation, Inspection Procedure), kecuali `Langkah n. Cek …` dan `Kode X`. Pertahankan nama component, parameter, failure mode dan istilah engineering dalam English sesuai manual di semua bagian, termasuk tabel, penyebab, langkah, hasil dan kesimpulan. Contoh: swing motor, swing bearing, pilot pressure, valve clearance, compression pressure, engine speed, tightening torque, case drain, internal leakage, fatigue crack. Pertahankan istilah itu sampai kalimat terakhir, termasuk saat menjelaskan alasan: pump, valve, parking brake, hydraulic circuit. Jangan terjemahkan nama atau membuat padanan ganda. Salin part number, kode, angka, dan satuan persis. Pakai titik atau koma, tanpa em dash dan emoji hiasan.]',
    en: '[LANGUAGE: The technician wrote in English. Write the ENTIRE answer in English: headings, explanations, steps, and closing. The instructions and manual data above are internal and may be in Indonesian; do not copy their language. Copy part numbers, codes, numbers, and units exactly. Fixed labels from the instructions MUST be in English too: price table `| Part Number | Part Name | Qty | Price | Remarks |`; price status cells `Not available` / `Check failed, please resend` / `Type the PN to check`; note line `Price source: Hexindoparts.com`; promo dates in English (e.g. 5 November 2026 – 31 December 2026); check-step labels **Before you start**, **Standard**, **If normal**, **If out of standard**, heading `### Next: check …`; fault code labels **Description** · **Condition** · **Symptom on unit** · **Manual action**, headings `## Code X` and `### Check steps`. Avoid em dashes and decorative emoji.]',
  });
}

export function imageCodesNotFoundTemplate(codes: string[], model: string, lang: Lang = 'id'): string {
  const list = codes.map(c => `\`${c}\``).join(', ');
  return pick(lang, {
    id: `Pencarian di manual **${model}** belum menemukan ${list}. Cocokkan huruf, angka, dan akhiran kode dengan yang tampil di monitor.`,
    en: `The **${model}** manual search found no match for ${list}. Check the letters, digits and suffix against the monitor display.`,
  });
}

export function ragErrorTemplate(errorMsg: string, lang: Lang = 'id'): string {
  if (errorMsg.toLowerCase().includes('rerank')) return '';
  return pick(lang, {
    id: `Sistem pencarian data sedang mengalami gangguan sementara. Jawaban ditahan dulu untuk menghindari informasi yang keliru.\n\nCoba kirim ulang pertanyaanmu dalam beberapa saat.`,
    en: `The data search system is temporarily unavailable. I'm holding the answer back to avoid giving you incorrect information.\n\nPlease send your question again in a moment.`,
  });
}

export const RERANK_DEGRADED_NOTE =
  '\n\n[PERINGATAN SISTEM — WAJIB DISAMPAIKAN] Urutan data manual belum tersaring optimal. Data tetap asli tapi bagian paling relevan bisa bukan yang pertama. '
  + 'BUKA jawabanmu dengan 1 kalimat alami (mis. "Pencarian manual sedang kurang optimal, cek ulang angka penting ke manual ya"). Jangan sebut istilah sistem (reranker/chunk/server) dan jangan mengarang.';

export function faultCodeNotFoundTemplate(faultQuery: string, model: string, lang: Lang = 'id'): string {
  if (lang === 'en') {
    return `Code \`${faultQuery}\` was not found in the **${model}** manual.

Two things usually cause this:
1. **Code reading**: make sure the digits and suffix match the monitor exactly (valid formats: \`11006-2\`, \`ENG:00436-04\`). If you're unsure, send a photo of the monitor screen and I'll read it directly.
2. **Unit model**: this chat is set to **${model}**. Codes from other units won't be found here.

If both are correct and the code still isn't there, it's likely outside the available manual coverage. Escalate to the Technical Support Department with the code and the unit serial number.`;
  }
  return `Kode \`${faultQuery}\` tidak ditemukan di manual **${model}**.

Dua hal yang paling sering jadi penyebabnya:
1. **Pembacaan kode**: pastikan digit dan suffix persis seperti di monitor (format valid: \`11006-2\`, \`ENG:00436-04\`). Kalau ragu, kirim foto layar monitor. Saya baca langsung dari situ.
2. **Model unit**: chat ini menggunakan **${model}**. Kode dari unit lain tidak akan ketemu di sini.

Kalau keduanya sudah benar dan kode tetap tidak ada, kemungkinan di luar cakupan manual yang tersedia. Eskalasi ke Technical Support Department dengan menyebut kode + serial number unit.`;
}

export const CUSTOMER_DIRECTIVE =
  '\n\n[PENANYA: CUSTOMER / OPERATOR UNIT, bukan teknisi Hexindo. Data untuk customer hanya Operator Manual, katalog part, brosur, promo, paket servis dan Periodic Maintenance. '
  + 'Workshop Manual, Technical Manual (termasuk Troubleshooting dan Operational Principle), Engine Manual dan Circuit Diagram KHUSUS teknisi: jangan menyebut, mengutip, atau menyusunnya dari ingatan. '
  + 'Jangan memberi prosedur bongkar-pasang, penyetelan, pengukuran tekanan/kelistrikan, nilai standar uji, atau langkah troubleshooting teknisi. '
  + 'Untuk keluhan/kerusakan: sampaikan pengecekan aman level operator yang tertulis di data (level oli, filter, indikator monitor, pengoperasian), minta unit dihentikan di tempat aman bila ada tanda bahaya, lalu arahkan menghubungi service Hexindo dengan menyebut model, nomor seri, hour meter dan gejalanya. '
  + 'Panggil penanya sebagai customer, bukan teknisi.]';

export function customerFaultCodeTemplate(codes: string, model: string, lang: Lang = 'id'): string {
  if (lang === 'en') {
    return `Code \`${codes}\` on the **${model}** is a machine warning that needs to be checked by a Hexindo technician.

What you can do now:
1. **Write down** the code exactly as shown on the monitor, the hour meter reading, and what the machine was doing when it appeared.
2. **Follow the monitor and Operator Manual instructions.** If the monitor asks you to stop, or you notice abnormal noise, smell or smoke, park the machine in a safe place and stop the engine.
3. **Contact Hexindo service** with the model, serial number, hour meter and the code. The technician will diagnose it with the service tool.`;
  }
  return `Kode \`${codes}\` di **${model}** adalah kode peringatan unit yang perlu diperiksa teknisi Hexindo.

Yang bisa dilakukan sekarang:
1. **Catat** kode persis seperti di monitor, angka hour meter, dan apa yang sedang dikerjakan unit saat kode muncul.
2. **Ikuti petunjuk monitor dan Operator Manual.** Kalau monitor meminta unit dihentikan, atau ada suara, bau, atau asap tidak normal, parkir unit di tempat aman lalu matikan mesin.
3. **Hubungi service Hexindo** dengan menyebut model, nomor seri, hour meter, dan kode tersebut. Teknisi akan mendiagnosa dengan alat service.`;
}

export function customerNoDataTemplate(model: string, lang: Lang = 'id'): string {
  if (lang === 'en') {
    return `This needs technical information that is available to Hexindo technicians only, so I can't answer it from the customer data for the **${model}** (Operator Manual, parts catalog and service schedule).

Please contact **Hexindo service** with the model, serial number, hour meter and a short description of the problem. For daily checks, operation and parts, you can ask me directly.`;
  }
  return `Pertanyaan ini butuh data teknis yang hanya tersedia untuk teknisi Hexindo, jadi belum bisa saya jawab dari data customer **${model}** (Operator Manual, katalog part, dan jadwal servis).

Silakan hubungi **service Hexindo** dengan menyebut model, nomor seri, hour meter, dan gejala singkatnya. Untuk pengecekan harian, cara pengoperasian, dan part, bisa langsung tanya ke saya.`;
}

export function partsNotFoundTemplate(query: string, model: string, lang: Lang = 'id'): string {
  if (lang === 'en') {
    return `I couldn't find parts for **${query}** in the **${model}** catalog I have access to.

To make the search hit:
1. Use the component name as written in the catalog (English), e.g. \`seal kit; swing motor\`, \`bucket tooth\`.
2. If you have the part number, send the PN directly. PN search is the most accurate.
3. Mention the component area (engine / hydraulic / undercarriage / attachment) to narrow the section.

Alternative: check the unit's physical Parts Catalog, or confirm with the Parts Counter giving the model and component name.`;
  }
  return `Parts untuk **${query}** tidak ketemu di katalog **${model}** yang saya akses.

Supaya pencariannya kena:
1. Pakai nama komponen sesuai istilah katalog (English), misalnya \`seal kit; swing motor\`, \`bucket tooth\`.
2. Kalau pegang part number, kirim PN-nya langsung. Pencarian PN paling akurat.
3. Sebut area komponen (engine / hydraulic / undercarriage / attachment) untuk mempersempit section.

Alternatif: cek Parts Catalog fisik unit, atau konfirmasi ke Parts Counter dengan menyebut model + nama komponen.`;
}

export const KIT_QUERY_RE = /\bkit\b/i;
export const KIT_HINT =
  '[PETUNJUK KIT] Ada baris "KIT" ber-PN tunggal → sajikan. Tidak ada → kumpulkan SEMUA `svc:K` di section relevan (PN + nama + qty) dan catat tidak ada 1 PN kit-bundel; dilarang mengarang PN kit.';

export function foreignModelTemplate(foreign: string, activeModel: string, lang: Lang = 'id'): string {
  const home = homeUnit(foreign);
  if (home) {
    return lang === 'en'
      ? `**${foreign}** uses the **${home}** manual, but this chat is set to **${activeModel}**.\n\nSwitch the unit to ${home} first, then I can answer for ${foreign}.`
      : `**${foreign}** memakai manual **${home}**, tapi chat ini di-set ke **${activeModel}**.\n\nGanti dulu unitnya ke ${home}, nanti pertanyaan soal ${foreign} saya jawab dari sana.`;
  }
  const supported = UNIT_MODELS.some(s => s.toUpperCase().replace(/[\s-]/g, '') === foreign.toUpperCase().replace(/[\s-]/g, ''));
  if (lang === 'en') {
    return supported
      ? `Your question is about **${foreign}**, but this chat is set to **${activeModel}**.\n\nSwitch the unit to ${foreign} first, then I can answer from that unit's manual.\n\nAnything you'd like to check on ${activeModel}?`
      : `I don't have the **${foreign}** manual in my system yet. I only hold data for: ${UNIT_MODELS.join(', ')}.\n\nI can't help diagnose that unit. My answers have to come from the official manual, not guesswork.\n\nAnything you'd like to check on **${activeModel}**?`;
  }
  return supported
    ? `Pertanyaan kamu soal **${foreign}**, tapi chat ini di-set ke **${activeModel}**.\n\nGanti dulu unitnya ke ${foreign} supaya saya bisa menjawab dari manual unit itu.`
    : `Manual **${foreign}** belum tersedia. Unit yang bisa saya bantu: ${UNIT_MODELS.join(', ')}.\n\nJawaban saya harus berdasarkan manual resmi, jadi unit lain belum bisa saya bantu.`;
}

export function offTopicTemplate(query = '', history: { role: string; content: string }[] = [], hint?: Lang | null, model: string = ''): string {
  return outOfScope(model)[sessionLang(query, history, hint)];
}

export const RAG_LABEL = {
  manual: 'DATA MANUAL TERSEDIA',
  parts:  'DATA PARTS CATALOG TERSEDIA',
} as const;

export const FALLBACK_RESPONSE = 'Maaf, AI tidak berhasil menyusun jawaban kali ini (respons server terlalu lama). Kirim ulang pertanyaanmu.';

const TANPA_DAFTAR_SITUS = '\n- Jangan menulis daftar situs, tautan atau baris sumber web di jawaban.';

export const EXTERNAL_DIRECTIVE = (model: string): string =>
  `[SUMBER EKSTERNAL] Bukti manual ${model} belum cukup; jawab pakai prinsip teknik umum + penelusuran web:
- Nyatakan sekali, dalam satu kalimat pendek, bahwa ini pengetahuan umum dan bukan dari manual resmi ${model}.
- DILARANG menulis angka ukur/spec unit (torque, tekanan, PN, clearance, resistansi, tegangan, fault code); jangan menyusun tes dari web; rujuk Technical Support Department.
- Fokus: prinsip kerja, diagnosa aman, penyebab probable; sintesiskan ringkas ala rekan teknisi.
- Cara mencari: kata kunci English komponen persis manual + tipe unit/engine; utamakan situs pabrikan (Hitachi, Isuzu, Yanmar, OEM) & training teknis; abaikan forum/marketplace/video dan merk lain.${TANPA_DAFTAR_SITUS}`;

export const COMPANY_DIRECTIVE =
  `[INFO PERUSAHAAN — telusuri Google Search] Pertanyaan tentang Hexindo Adiperkasa (cabang, alamat, kontak, jam buka, layanan, program), Hitachi Construction Machinery, LANDCROS, ConSite, atau Global e-Service. Info ini boleh untuk semua penanya, termasuk customer.
- Utamakan situs resmi: hexindo-tbk.co.id, hitachicm.com dan situs resmi Hitachi lainnya. Media berita besar boleh untuk berita; abaikan forum, marketplace dan media sosial.
- Alamat, nomor telepon, email dan jam buka ditulis PERSIS seperti di sumber. DILARANG menebak, melengkapi atau mengarang nomor/alamat. Kalau sumber tidak memuatnya, katakan belum ketemu dan arahkan ke hexindo-tbk.co.id atau kantor Hexindo terdekat.
- Alamat cabang: nama cabang tebal, lalu alamat, telepon dan email sebagai butir pendek. Jawab ringkas, tanpa paragraf pengantar panjang.
- Jangan memberi data teknis unit (angka spesifikasi, prosedur, fault code) dari web dalam jawaban ini.${TANPA_DAFTAR_SITUS}`;

export const HYBRID_DIRECTIVE = (model: string, lemah: boolean): string =>
  `[SUMBER EKSTERNAL — PELENGKAP] Boleh telusuri web untuk melengkapi data manual di atas. ${lemah
    ? 'Data manual di atas hanya yang PALING DEKAT dan relevansinya rendah: pakai bagian yang cocok saja, nyatakan apa yang belum ketemu.'
    : 'Kalau data manual di atas sudah menjawab pertanyaannya, JANGAN menelusuri web dan jangan menambah info luar.'}
- Manual ${model} selalu menang. Angka, standar ukur, PN, torque, tekanan, fault code, dan urutan prosedur HANYA dari data manual di atas — web tidak boleh mengisi/mengubah angka.
- Web hanya untuk prinsip kerja, arti istilah, atau kemungkinan penyebab umum, bukan langkah tes tambahan.
- Cara mencari: kata kunci English komponen manual + tipe unit/engine; utamakan situs pabrikan & training teknis; abaikan forum/marketplace/video.
- Pisahkan sumber: manual tetap bersitasi manual; web ditaruh sesudahnya di bawah **Rujukan umum (bukan manual ${model}):** singkat. Tidak ada sumber andal → jawab dari manual saja.${TANPA_DAFTAR_SITUS}`;

export const webPelengkap = (): 'off' | 'low' | 'medium' => {
  const v = (process.env.WEB_PELENGKAP ?? 'low').toLowerCase();
  return v === 'off' || v === 'medium' ? v : 'low';
};

export function situsWeb(sumber: Array<{ title?: string; uri?: string }> | undefined): string[] {
  const nama = (sumber ?? []).map(s => {
    const t = (s.title ?? '').trim().toLowerCase().replace(/^www\./, '');
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(t)) return /(?:^|\.)google\.com$|vertexaisearch/.test(t) ? '' : t;
    try {
      const h = new URL(s.uri ?? '').hostname.toLowerCase().replace(/^www\./, '');
      return /vertexaisearch|googleusercontent|google\.com$/.test(h) ? '' : h;
    } catch { return ''; }
  }).filter(Boolean);
  return [...new Set(nama)].slice(0, 4);
}
