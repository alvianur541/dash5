const config = require('./config');

function buatAlamat({ SUPABASE_ANON_KEY, SUPABASE_URL }, env = process.env) {
  const GOOGLE_AKTIF = env.GOOGLE_DATA === 'on';
  const lama = SUPABASE_URL && SUPABASE_ANON_KEY ? SUPABASE_URL.replace(/\/+$/, '') : '';
  const lokal = `http://127.0.0.1:${env.PORT || 8080}/google`;
  const dariGoogle = token => GOOGLE_AKTIF && require('./google/kunci').tokenGoogle(token);
  return {
    GOOGLE_AKTIF,
    dariGoogle,
    alamatData: token => (dariGoogle(token) ? lokal : lama),
    alamatUtama: () => (GOOGLE_AKTIF && env.DATA_UTAMA === 'google' ? lokal : lama),
    kepalaData: token => ({ apikey: SUPABASE_ANON_KEY || 'dash5', Authorization: `Bearer ${token}` }),
  };
}

module.exports = { buatAlamat, ...buatAlamat(config) };
