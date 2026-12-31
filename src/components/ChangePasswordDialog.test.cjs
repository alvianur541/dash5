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
  '../hooks/useBackClose': { useBackClose() {} },
};
const context = { module: { exports: {} }, require: name => mocks[name] ?? require(name) };
vm.runInNewContext(transformSync(source, { loader: 'tsx', jsx: 'automatic', format: 'cjs' }).code, context);

test('password fields have persistent, distinct labels associated with their inputs', () => {
  const html = renderToStaticMarkup(createElement(context.module.exports.ChangePasswordDialog, { open: true, onClose() {} }));
  for (const text of ['Password baru', 'Konfirmasi password']) {
    assert.match(html, new RegExp(`<label[^>]*>(?:<span[^>]*>)?${text}(?:</span>)?<input[^>]*type="password"`));
  }
});

test('new passwords are long enough and never the NIK, digits only or the account name', () => {
  const { passwordProblem } = context.module.exports;
  for (const bad of ['', 'H0123456', 'abc123456', '1234567890', 'h01234567890', 'budisantoso99']) {
    assert.equal(typeof passwordProblem(bad, 'budisantoso@example.com'), 'string', bad);
  }
  assert.equal(passwordProblem('kunci-ring-17', 'budisantoso@example.com'), null);
  assert.equal(passwordProblem('kunci-ring-17', null), null);
});

test('changing the password signs out every other device', () => {
  assert.match(source, /updateUser\(\{ password: pwNew \}\)[\s\S]*signOut\(\{ scope: 'others' \}\)/);
});

test('this device signs in again with the new password before the others are signed out', () => {
  assert.match(source, /updateUser\(\{ password: pwNew \}\)[\s\S]*signInWithPassword\(\{ email: user\.email, password: pwNew \}\)[\s\S]*signOut\(\{ scope: 'others' \}\)/);
});
