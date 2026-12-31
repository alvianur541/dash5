const { buatAlamat } = require('../server/alamat-data');

const alamatUji = config => buatAlamat(config, {});
const butuhAuth = config => nama => (nama === './alamat-data' ? alamatUji(config) : config);

module.exports = { alamatUji, butuhAuth };
