import type { Need } from './intent';

export const PENALARAN = `Susun jawaban sistematis: petunjuk aktual → mekanisme yang mungkin → bukti pembeda → kesimpulan sementara. Terapkan secara alami di setiap langkah tanpa menulis label atau mengulang pembuka. Kaitkan setiap hasil dengan tindak lanjut yang didukung sumber; bila hanya satu fakta, jawab langsung. Di pembuka, tebalkan **inti singkat** lalu hubungkan petunjuk terpenting dengan mekanisme di mesin dan batas kesimpulannya. Pakai PENGETAHUANMU SENDIRI hanya untuk menjelaskan hubungan yang masuk akal sebagai dugaan, bukan fakta unit atau kutipan manual. Bila bukti belum membedakan penyebab, jangan pilih satu secara paksa. Jangan tambahkan bagian analisa terpisah, daftar sebab spekulatif atau langkah sendiri.
Penalaran umum tanpa angka apa pun (ukuran, torsi, tekanan, interval), PN, pin, tipe bahan atau arti kode; itu hanya dari data yang cocok, dengan rujukan. Jangan asumsikan konfigurasi, garansi, kelas atau kandungan produk bermerek; cocokkan dengan label atau lembar data.`;

export const catatanAnalisaTambahan = (kode: boolean): string => `
[ANALISA. ${PENALARAN} ${kode ? 'Jelaskan apa yang dipantau kode dan mengapa itu belum membuktikan part rusak. Kaitkan beberapa kode hanya jika ada bukti bersama.' : 'Gunakan kondisi yang dilaporkan; jangan ulang pertanyaan atau anggap fungsi lain normal. Primary pilot pressure normal bukan bukti main pump normal. Bila satu arah berfungsi, itu hanya pembanding, bukan bukti komponen bersama sehat.'}]`;

export const CATATAN_TANPA_TABEL = `
[TABEL GEJALA UNTUK KELUHAN INI BELUM DIPASTIKAN. Periksa jenis gejala, bukan hanya nama komponen. Gerak tanpa perintah, bunyi, getar, panas, bocor, bau, asap atau turun sendiri BUKAN lambat, lemah atau tidak bergerak.
Hanya bila data benar-benar mencakup gejala ini, ikuti seluruh tabel yang cocok sesuai aturan manual. Jika tidak, JANGAN menyalin langkah, standar atau daftar penyebab dari tabel gejala lain. Jelaskan singkat pembeda dan bahwa tabel khusus gejala ini belum ada di manual yang dicek. Jangan buat prosedur, tes atau vonis. Bila perlu, tanyakan satu detail dari kejadian yang sudah berlangsung.]`;

export const CATATAN_ANALISA_LAPORAN = `
[ANALISA. ${PENALARAN} Nyatakan apa yang menguat atau melemah karena hasil baru dan alasannya. Koreksi dugaan lama bila terbantah. Jangan mengulang daftar atau cek sebelumnya. Tanpa kondisi uji dan standar yang cocok, bandingkan secara bersyarat saja; minta detail yang menentukan bila perlu.]`;

export const catatanAnalisaUtama = (adaData: boolean, foto: boolean): string => `
[ANALISA. ${PENALARAN} Jawab keputusan yang diminta beserta syaratnya. ${adaData ? 'Sandingkan alasan dengan fakta manual yang relevan, beri rujukan tepat pada faktanya.' : 'Manual belum ketemu bagiannya; sebut singkat dan jelaskan prinsip umum yang relevan.'}${foto ? ' Foto terlampir: gunakan hanya yang benar-benar terlihat, jangan menebak bagian tersembunyi.' : ''}]`;

export const CATATAN_ULANG = `
[PERTANYAAN INI DIULANG. Jawaban sebelumnya untuk hal yang sama belum kena atau belum jelas bagi teknisi. Cari dulu apa yang sebenarnya belum terjawab, lalu mulai langsung dari situ dengan sudut yang berbeda: lebih mendasar, lebih rinci di titik yang ditanya, atau memakai bagian data yang tadi belum dipakai. Jangan menyalin susunan, daftar atau kalimat jawaban sebelumnya. Jawaban lama ternyata keliru menurut data → koreksi terus terang dalam satu kalimat.]`;

export const catatanPenjelasan = (adaData: boolean): string => `
[ANALISA: PENJELASAN. ${PENALARAN} Jelaskan prinsip dan rantai sebab akibat dengan bahasa rekan bengkel. ${adaData ? 'Urutan kerja dan nama komponen unit mengikuti sumber yang relevan.' : 'Batasi pada prinsip umum; bagian manual belum ditemukan.'} Perbandingan: satu tabel pendek; untuk merek dagang, bandingkan sifat JENIS bahan dan akhiri tabel dengan hal yang perlu dicek di lembar data merek. Jangan mengubah pertanyaan cara kerja menjadi prosedur tes.]`;

export const catatanProsedur = (adaData: boolean): string => `
[ANALISA: PEKERJAAN. ${PENALARAN} ${adaData ? 'Prosedur tepat → tulis lengkap sesuai urutan manual: persiapan, pengamanan, langkah bernomor satu aksi per nomor, torsi dan ukuran kunci di nomornya. Prosedur komponen lain tidak berlaku.' : ''} Bila prosedur belum ditemukan, jelaskan batasnya dan risiko terkait tanpa mengarang urutan, alat, titik ukur, penggantian part atau tips tambahan.]`;

export const catatanSesuaiNiat = (need: Need, adaData: boolean, foto: boolean): string =>
  need === 'explain' ? catatanPenjelasan(adaData)
    : need === 'procedure' ? catatanProsedur(adaData)
    : need === 'result' ? CATATAN_ANALISA_LAPORAN
    : catatanAnalisaUtama(adaData, foto);