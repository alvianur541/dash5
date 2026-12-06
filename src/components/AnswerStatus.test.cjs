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

test('status pencarian mengikuti semua panggilan paralel, termasuk dua panggilan ke manual yang sama', () => {
  const events = [manual, manual, catalog, { ...manual, type: 'tool_result', found: false }];
  assert.match(status(events), /Membaca Technical Manual dan Parts Catalog/);
  events.push({ ...catalog, type: 'tool_result', found: true });
  assert.match(status(events), /Membaca Technical Manual<\/span>/);
  events.push({ ...manual, type: 'tool_result', found: true });
  assert.match(status(events), /Menyusun jawaban dari Parts Catalog dan Technical Manual/);
});

test('animasi berpindah mengikuti foto, dokumen dan hasil pencarian', () => {
  assert.match(status([]), /activity-read/);
  assert.match(status([], true), /activity-scan/);
  assert.match(status([{ type: 'thinking', message: 'Memindai layar monitor untuk fault code…' }]), /activity-scan/);
  assert.match(status([catalog]), /activity-lookup/);
  const missed = status([catalog, { ...catalog, type: 'tool_result', found: false }]);
  assert.match(missed, /activity-write/);
  assert.match(missed, /Menyusun jawaban<\/span>/);
});

test('status memakai tipografi isi jawaban dan hanya teks aktivitas yang diumumkan', () => {
  const html = status([manual]);
  assert.match(html, /class="markdown-body answer-status" role="status" aria-atomic="true"/);
  assert.match(html, /class="activity-mark activity-lookup" aria-hidden="true"/);
  assert.doesNotMatch(html, /ZX200-5G|activity-detail/);
});

test('sumber yang sudah ketemu tampil sebagai chip di bawah status, tidak ikut dibacakan', () => {
  const html = status([manual, { ...manual, type: 'tool_result', found: true }]);
  assert.match(html, /<ul class="activity-trail" aria-hidden="true"><li[^>]*>.*Technical Manual<\/li><\/ul>/);
  assert.doesNotMatch(status([manual]), /activity-trail/);
  assert.doesNotMatch(status([]), /activity-time/);
});

test('stream memakai titik aksen, blok baru memudar masuk, stop tidak lagi tampak mati, dan semua gerak hilang saat reduced motion', () => {
  const css = readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  assert.match(css, /\.answer-stream > \*, \.answer-stream li, \.answer-stream tbody tr \{ animation: var\(--stream-in\); \}/);
  assert.match(css, /border-radius: 999px;\s*margin-inline-start: 0\.3em;[\s\S]*?background: var\(--accent-main\);/);
  assert.match(css, /\.composer-stop::before \{[\s\S]*?animation: stop-orbit/);
  assert.match(css, /--cursor-animation: none; --stream-in: none;/);
  assert.match(css, /\.markdown-body\.answer-status, \.ai-msg-wrap > \.ai-actions, \.composer-stop::before \{ animation: none !important; \}/);
  const input = readFileSync(path.join(__dirname, 'MessageInput.tsx'), 'utf8');
  assert.doesNotMatch(input, /disabled && "opacity-60"/);
});
