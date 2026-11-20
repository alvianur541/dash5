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
const status = events => renderToStaticMarkup(createElement(AnswerStatus, { events }));
const manual = { type: 'tool_call', tool: 'search_technical_manual' };
const catalog = { type: 'tool_call', tool: 'search_parts_catalog' };

test('status pencarian mengikuti semua panggilan paralel, termasuk dua panggilan ke manual yang sama', () => {
  const events = [manual, manual, catalog, { ...manual, type: 'tool_result', found: false }];
  assert.match(status(events), /Menelusuri referensi/);
  events.push({ ...catalog, type: 'tool_result', found: true });
  assert.match(status(events), /Mencari di Technical Manual/);
  events.push({ ...manual, type: 'tool_result', found: true });
  assert.match(status(events), /Menyiapkan jawaban/);
});
