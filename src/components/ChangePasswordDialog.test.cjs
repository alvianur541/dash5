const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const source = readFileSync(`${__dirname}/ChangePasswordDialog.tsx`, 'utf8');
const mocks = {
  './AuthProvider': { useAuth: () => ({ user: {} }) },
  '../services/supabase': { supabase: null },
};
const context = { module: { exports: {} }, require: name => mocks[name] ?? require(name) };
vm.runInNewContext(transformSync(source, { loader: 'tsx', jsx: 'automatic', format: 'cjs' }).code, context);

test('password fields have persistent, distinct labels associated with their inputs', () => {
  const html = renderToStaticMarkup(createElement(context.module.exports.ChangePasswordDialog, { open: true, onClose() {} }));
  for (const text of ['Password baru', 'Konfirmasi password']) {
    assert.match(html, new RegExp(`<label[^>]*>(?:<span[^>]*>)?${text}(?:</span>)?<input[^>]*type="password"`));
  }
});
