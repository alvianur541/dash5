const fs = require('fs');
const vm = require('vm');
const http = require('http');
const { createRequire } = require('module');
const path = require('path');
const express = require('express');
const { suite } = require('../helpers.cjs');
const { alamatUji } = require('../alamat-uji.cjs');

module.exports = async () => {
  const { t, done } = suite('SSE ev:figures (server.js)');
  const saved = { on: process.env.ENABLE_MANUAL_FIGURES, models: process.env.MANUAL_FIGURES_MODELS, port: process.env.PORT };
  process.env.ENABLE_MANUAL_FIGURES = 'true';
  process.env.PORT = '0';
  delete process.env.MANUAL_FIGURES_MODELS;
  const app = express();
  app.listen = () => {};
  const realRequire = createRequire(path.resolve(__dirname, '../../server.js'));
  const config = { ...realRequire('./server/config'), SUPABASE_URL: 'https://unused.test', SUPABASE_ANON_KEY: 'test', PROJECT_ID: 'test' };
  const seen = [];
  const FIG = { id: '00000000-0000-4000-8000-000000000001', title: 'FUSE BOX', kind: 'component', docName: 'Circuit Diagram ZX200-5G (TTDCD-EN-01)', kategori: 'Circuit Diagram', pageNum: 1, storagePath: 'zx200-5g/circuit-diagram-ttdcd-en-01/p0001_x_13b0e762.webp', width: 1687, height: 1197 };
  const fakeRequire = name => {
    if (name === 'express') return Object.assign(() => app, express);
    if (name === './server/auth') return {
      rateLimit: (_q, _s, next) => next(), securityHeaders() {},
      verifyToken: (req, _res, next) => { req.authUser = { id: 'u1', email: 'h1@dash5.internal' }; req.authToken = 'tok'; next(); },
    };
    if (name === './server/config' || name === './config') return config;
    if (name === './server/alamat-data') return alamatUji(config);
    if (name === './dist/orchestrator.cjs') return {
      ...realRequire(name),
      runWithDeps: (_deps, fn) => fn(),
      instrumentDeps: d => { seen.push(d.figures); seen.deps = d; return d; },
      generateResponseStream: async (_unit, _name, _history, _input, onChunk) => {
        onChunk('jawaban'); if (seen.deps.figures?.enabled) { if (_input === 'unit tidak mau swing') seen.deps.meta.figureSuggestions = [FIG]; else seen.deps.meta.figures = [FIG]; } return 'jawaban';
      },
      generateResponse: async (_u, _n, _h, _i, _a, onChunk) => { onChunk('foto'); return 'foto'; },
    };
    if (name === '@supabase/postgrest-js') return { PostgrestClient: class {} };
    if (name === './server/observability') return { ...realRequire(name), catatPemakaian() {}, registerMetrics() {} };
    if (name === './server/upstream') return { ...realRequire(name), getAccessToken: async () => 'offline' };
    if (name === './server/transcribe') return () => {};
    return realRequire(name);
  };
  const context = { console, process, AbortController, AbortSignal, setTimeout, clearTimeout };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../server.js'), 'utf8'), { ...context, require: fakeRequire });
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const ask = async body => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/ask`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' }, body: JSON.stringify(body),
    });
    return (await r.text()).split('\n\n').filter(Boolean).map(l => JSON.parse(l.slice(6)));
  };
  try {
    const ev = await ask({ model: 'ZX200-5G', userInput: 'gambar fuse box' });
    const order = ev.map(e => e.ev).join(',');
    t(order === 'text,figures,meta,done', `urutan frame: ${order}`);
    const fig = ev.find(e => e.ev === 'figures');
    t(fig && fig.figures[0].storagePath === FIG.storagePath && !/https?:|base64/.test(JSON.stringify(fig)), 'frame figures berisi referensi saja (tanpa URL)');
    t(!ev.find(e => e.ev === 'meta').full.includes('webp'), 'teks jawaban (meta.full) tidak berisi path gambar');

    const chip = await ask({ model: 'ZX200-5G', userInput: 'unit tidak mau swing' });
    const fchip = chip.find(e => e.ev === 'figures');
    t(fchip && fchip.figures.length === 0 && fchip.suggestions[0]?.storagePath === FIG.storagePath, 'hanya sugesti (tanpa gambar) → frame figures tetap dikirim dengan suggestions');

    const live = await ask({ model: 'ZX200-5G', userInput: 'gambar fuse box', source: 'live' });
    t(seen.at(-1)?.enabled === false && !live.some(e => e.ev === 'figures'), 'Live Voice: figures mati');
    await ask({ model: 'ZX48U-5A', userInput: 'gambar mesin' });
    t(seen.at(-1)?.enabled === true, 'ZX48U aktif dalam konfigurasi bawaan');
    await ask({ model: 'ZX138MF-5G', userInput: 'gambar regulator pompa' });
    t(seen.at(-1)?.enabled === true, 'ZX138MF aktif dalam konfigurasi bawaan');
    await ask({ model: 'ZX65USB-5A', userInput: 'gambar fuse box' });
    t(seen.at(-1)?.enabled === true, 'ZX65USB aktif dalam konfigurasi bawaan');
    await ask({ model: 'ZW140', userInput: 'gambar fuse box' });
    t(seen.at(-1)?.enabled === true, 'ZW140 aktif dalam konfigurasi bawaan');
    await ask({ model: 'KCM 60ZV', userInput: 'gambar fuse box' });
    t(seen.at(-1)?.enabled === true, 'KCM 60ZV aktif dalam konfigurasi bawaan');
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (saved.on === undefined) delete process.env.ENABLE_MANUAL_FIGURES; else process.env.ENABLE_MANUAL_FIGURES = saved.on;
    if (saved.models === undefined) delete process.env.MANUAL_FIGURES_MODELS; else process.env.MANUAL_FIGURES_MODELS = saved.models;
    if (saved.port === undefined) delete process.env.PORT; else process.env.PORT = saved.port;
  }
  return done();
};
