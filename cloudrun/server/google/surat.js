const nodemailer = require('nodemailer');

const SERVER = process.env.SURAT_SERVER || 'smtps://smtp.gmail.com:465';
const PENGIRIM = process.env.SURAT_PENGIRIM || '';
const SANDI = process.env.SURAT_SANDI || '';
const PENGELOLA = process.env.SURAT_PENGELOLA || PENGIRIM;
const ALAMAT_APP = (process.env.SURAT_ALAMAT_APP || 'https://dash5.my.id').replace(/\/+$/, '');
const NAMA_APP = 'Hexindo Technical Assistant';
const BATAS_MS = 6_000;

const suratNyala = !!(PENGIRIM && SANDI);
const pos = suratNyala ? nodemailer.createTransport({
  url: SERVER, auth: { user: PENGIRIM, pass: SANDI }, connectionTimeout: BATAS_MS, greetingTimeout: BATAS_MS, socketTimeout: BATAS_MS,
}) : null;

const aman = teks => String(teks).replace(/[&<>"']/g, h => `&#${h.charCodeAt(0)};`);

function isiSurat({ judul, kalimat, tombol, tautan, kaki }) {
  const text = [judul, ...kalimat, `${tombol}: ${tautan}`, kaki].join('\n\n');
  const html = `<!doctype html><html lang="id"><body style="margin:0;padding:24px 12px;background:#f5f5f5;font-family:'Open Sans',Arial,sans-serif;color:#2d2d2d">
<div style="max-width:480px;margin:0 auto;padding:28px 24px;background:#ffffff;border-radius:16px">
<p style="margin:0 0 20px;font-size:14px;font-weight:700">${NAMA_APP}</p>
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.3">${aman(judul)}</h1>
${kalimat.map(k => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55">${aman(k)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${aman(tautan)}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:#ff6600;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none">${aman(tombol)}</a></p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#6b6b6b">${aman(kaki)}</p>
</div></body></html>`;
  return { text, html };
}

async function kirim(jenis, tujuan, subject, isi) {
  if (!pos || !tujuan) return 'mati';
  let pewaktu;
  try {
    await Promise.race([
      pos.sendMail({ from: { name: NAMA_APP, address: PENGIRIM }, to: { name: '', address: tujuan }, subject, ...isiSurat(isi) }),
      new Promise((_, gagal) => { pewaktu = setTimeout(() => gagal(new Error('batas waktu')), BATAS_MS); }),
    ]);
    console.info('[surat] %s terkirim', jenis);
    return 'terkirim';
  } catch (err) {
    console.error('[surat] %s gagal: %s %s', jenis, err?.code || '', err?.responseCode || (err?.code ? '' : err?.message));
    return 'gagal';
  } finally {
    clearTimeout(pewaktu);
  }
}

const kabariPengelola = ({ nama, jabatan, email }) => kirim('pendaftar baru', PENGELOLA, `Pendaftar baru: ${nama}`, {
  judul: 'Ada pendaftar baru',
  kalimat: [`${nama} (${jabatan}) mendaftar dengan ${email}.`, 'Buka Akun Teknisi untuk menyetujui atau menolak.'],
  tombol: 'Buka Akun Teknisi', tautan: `${ALAMAT_APP}/?akun`, kaki: 'Email ini dikirim otomatis setiap ada pendaftar baru.',
});

const kabariDisetujui = ({ nama, email }) => kirim('akun disetujui', email, `Akun ${NAMA_APP} Anda sudah aktif`, {
  judul: 'Akun Anda sudah aktif',
  kalimat: [`Halo${nama ? ` ${nama}` : ''}, pendaftaran Anda sudah disetujui.`, `Buka aplikasi, lalu pilih "Masuk / Daftar dengan Google" memakai ${email}.`],
  tombol: 'Buka aplikasi', tautan: ALAMAT_APP, kaki: 'Email ini dikirim otomatis. Abaikan bila Anda tidak merasa mendaftar.',
});

module.exports = { kabariDisetujui, kabariPengelola, suratNyala };
