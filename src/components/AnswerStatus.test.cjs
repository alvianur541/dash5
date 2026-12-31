const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const context = { module: { exports: {} }, require };
const source = readFileSync(path.join(__dirname, 'AnswerStatus.tsx'), 'utf8');
vm.runInNewContext(transformSync(source, { loader: 'tsx', jsx: 'automatic', format: 'cjs' }).code, context);
const { AnswerStatus } = context.module.exports;
const status = (events, photo = false) => renderToStaticMarkup(createElement(AnswerStatus, { events, photo }));
const manual = { type: 'tool_call', tool: 'search_technical_manual' };
const catalog = { type: 'tool_call', tool: 'search_parts_catalog' };

test('only the active status remains after a manual hit', () => {
  const hit = { ...manual, type: 'tool_result', found: true };
  const html = status([manual, hit]);
  assert.doesNotMatch(html, /field-match|Technical Manual|ditemukan|lucide-check/);
  assert.equal(html.match(/class="activity-label"/g)?.length, 1);
  assert.equal(html.match(/class="activity-dot"/g)?.length, 4);
  assert.match(html, /Menyusun jawaban/);
  assert.doesNotMatch(status([manual, catalog, hit]), /Technical Manual/);
});

test('status pencarian mengikuti semua panggilan paralel, termasuk dua panggilan ke manual yang sama', () => {
  const events = [manual, manual, catalog, { ...manual, type: 'tool_result', found: false }];
  assert.match(status(events), /Menelusuri manual dan katalog komponen/);
  events.push({ ...catalog, type: 'tool_result', found: true });
  assert.match(status(events), /Mencari referensi teknis<\/span>/);
  events.push({ ...manual, type: 'tool_result', found: true });
  assert.match(status(events), /Menyusun jawaban<\/span>/);
});

test('animasi berpindah mengikuti foto, dokumen dan hasil pencarian', () => {
  assert.match(status([]), /activity-read/);
  assert.match(status([]), />Membaca pertanyaan…</);
  assert.match(status([], true), /activity-scan/);
  assert.match(status([{ type: 'thinking', message: 'Memindai layar monitor untuk fault code…' }]), /activity-scan/);
  assert.match(status([catalog]), /activity-lookup/);
  const missed = status([catalog, { ...catalog, type: 'tool_result', found: false }]);
  assert.match(missed, /activity-write/);
  assert.match(missed, /Menyusun jawaban<\/span>/);
});

test('status selesai tidak menyisakan sumber lama', () => {
  const hit = tool => ({ type: 'tool_result', tool, found: true });
  const html = status([manual, catalog, hit(manual.tool), hit(catalog.tool)]);
  assert.doesNotMatch(html, /field-match|Technical Manual|Parts Catalog/);
  assert.doesNotMatch(source, /Masih diproses/);
  const seen = status([{ type: 'thinking', message: 'Terlihat hose — mencari di katalog…' }]);
  assert.match(seen, /activity-scan/);
  assert.match(seen, />Mencari komponen di katalog</);
  const css = readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  assert.match(css, /\.activity-label \{[^}]*overflow-wrap: anywhere/);
  assert.match(css, /\.activity-label \{[^}]*font-size: var\(--chat-sm\)/);
  assert.match(css, /\.activity-source \{[^}]*font-size: max\(12px, calc\(var\(--chat-fs\) - 3px\)\)/);
  assert.doesNotMatch(css, /\.field-match/);
  assert.doesNotMatch(css, /\.activity-wait/);
});

test('status memakai tipografi isi jawaban dan hanya teks aktivitas yang diumumkan', () => {
  const html = status([manual]);
  assert.match(html, /class="markdown-body answer-status" role="status" aria-atomic="true"/);
  assert.match(html, /class="activity-mark activity-lookup" aria-hidden="true"/);
  assert.match(html, /class="sr-only">Mencari referensi teknis<\/span>/);
  assert.match(html, /class="activity-caption" aria-hidden="true"/);
  assert.doesNotMatch(html, /ZX200-5G|activity-detail/);
});

test('antrean database: satu kalimat pendek, lalu kembali ke status pencarian', () => {
  const antre = { type: 'thinking', message: 'Sebentar, sedang antre…' };
  assert.match(status([manual, antre]), />Menunggu giliran pencarian</);
  assert.match(status([manual, antre, catalog]), />Menunggu giliran pencarian</);
  assert.match(status([manual, antre, { type: 'thinking', message: 'Antrean selesai' }]), /Mencari referensi teknis<\/span>/);
});
test('narasi memakai konteks yang dilaporkan server tanpa menebak hasil', () => {
  const think = message => ({ type: 'thinking', message });
  assert.match(status([], true), />Memeriksa foto</);
  assert.match(status([think('Terbaca kode E123 — mencocokkan ke manual…'), manual]), />Menelusuri arti kode E123</);
  assert.match(status([think('Terbaca part number 1234567 — mencari di katalog…'), catalog]), />Mencari komponen dengan PN 1234567</);
  assert.match(status([think('Mengecek harga di hexindoparts.com…')]), />Memeriksa harga suku cadang</);
  assert.match(status([think('Mencari 3 aspek paralel…')]), />Menelusuri 3 topik</);
  assert.match(status([think('Data manual lambat merespons, saya cari ulang…')]), />Mengulangi pencarian di manual</);
  assert.match(status([think('Menyusun diagnosis…')]), />Menyusun diagnosis awal</);
  assert.match(status([manual, { ...manual, type: 'tool_result', found: false }]), />Menyusun jawaban</);
});
test('narasi netral dan sumber aktif terpisah', () => {
  const html = status([manual, catalog]);
  assert.match(html, /Technical Manual · Parts Catalog/);
  assert.doesNotMatch(source, /\b(saya|aku|kami)\b/i);
  assert.match(status([{ type: 'thinking', message: 'Mengecek harga di hexindoparts.com…' }]), /Hexindo Parts/);
  assert.doesNotMatch(status([manual, { type: 'thinking', message: 'Sedang antre' }]), /Technical Manual/);
});
