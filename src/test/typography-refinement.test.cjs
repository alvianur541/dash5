const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const css = read('index.css').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = selector => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].trim() === selector).map(m => m[2]).join(';');
const property = (selector, name) => rule(selector).match(new RegExp(`(?:^|;)\\s*${name}:\\s*([^;]+)`))?.[1].trim();

test('conversation stays at 15px while line height and tables adapt on phones', () => {
  assert.match(css, /:root \{ --chat-fs: 15px; --chat-lh: 1\.6;/);
  assert.match(css, /@media \(max-width: 767px\) \{\s*:root \{ --chat-lh: 1\.55;/);
  for (const selector of ['.markdown-body', '.user-bubble', '.pocket-question']) {
    assert.equal(property(selector, 'font-size'), 'var(--chat-fs)');
  }
  assert.match(css, /:root \{ --chat-fs: 15px;[^}]*--tbl-fs: var\(--chat-fs\)/);
  assert.equal(css.match(/--chat-fs:/g).length, 1);
  assert.match(css, /:root \{ --chat-lh: 1\.55;[^}]*--tbl-fs: calc\(var\(--chat-fs\) - 1px\)/);
  for (const selector of ['.markdown-body table', '.markdown-body thead th', '.markdown-body table code', '.markdown-body td.md-num', '.markdown-body td.md-price']) {
    assert.equal(property(selector, 'font-size'), 'var(--tbl-fs)');
  }
  for (const selector of ['.markdown-body code', '.markdown-body .md-val']) {
    assert.equal(property(selector, 'font-size'), '1em');
  }
  for (const selector of ['.markdown-body table code', '.markdown-body td.md-num', '.markdown-body td.md-price']) {
    assert.equal(property(selector, 'font-weight'), '400');
  }
  assert.match(property('.markdown-body.answer-status', 'font'), /var\(--chat-fs\)/);
  assert.equal(property('.markdown-body', 'line-height'), 'var(--chat-lh)');
  assert.equal(property('.user-bubble', 'line-height'), '1.55');
  assert.equal(property('.pocket-question', 'line-height'), '1.6');
  assert.doesNotMatch(css, /@media[^{}]*\{\s*\.markdown-body\s*\{/);
  assert.equal(property('body', 'font-size'), '14px');
});

test('conversation uses Google Sans Flex with justified prose and square step numbers', () => {
  assert.equal(property('.ai-msg-wrap > .markdown-body', 'font-family'), 'var(--font-sans)');
  assert.equal(property('.ai-msg-wrap > .markdown-body', 'font-weight'), '350');
  assert.equal(property('.markdown-body h3.md-step', 'font-weight'), '650');
  assert.equal(readFileSync(path.join(__dirname, '..', '../public/fonts/google-sans-flex-latin-v1.woff2')).toString('ascii', 0, 4), 'wOF2');
  assert.equal(property('.ai-msg-wrap > .markdown-body', 'line-height'), '1.6');
  const prose = '.markdown-body :is(p:not(.md-source), li),\n.markdown-body.whitespace-pre-wrap';
  assert.equal(property(prose, 'text-align'), 'justify');
  assert.equal(property(prose, 'text-align-last'), 'start');
  assert.match(css, /@media \(max-width: 767px\) \{ \.markdown-body :is\(p:not\(\.md-source\), li\), \.markdown-body\.whitespace-pre-wrap \{ text-align: start; \} \}/);
  assert.equal(property(prose, 'text-wrap'), 'pretty');
  assert.equal(property('.markdown-body h3.md-step', 'font-size'), '16px');
  assert.equal(property('.markdown-body .md-step .md-step-no', 'min-width'), '26px');
  assert.equal(property('.markdown-body .md-step .md-step-no', 'border-radius'), 'var(--r-step)');
  assert.match(css, /--r-step: 2px;/);
});

test('base markdown and tables keep Google Sans Flex while codes and table numbers use self-hosted Geist Mono', () => {
  assert.equal(property('.markdown-body', 'font-family'), 'var(--font-sans)');
  assert.equal(property('.markdown-body table', 'font-family'), 'var(--font-sans)');
  assert.equal(property('.markdown-body .md-val', 'font-family'), 'inherit');
  assert.equal(property('.markdown-body table .md-val', 'font-family'), 'var(--font-mono)');
  assert.match(css, /font-family: 'Geist Mono'[^}]*url\('\/fonts\/geist-mono-v1\.woff2'\)/);
  assert.ok(readFileSync(path.join(__dirname, '..', '../public/fonts/geist-mono-v1.woff2')).subarray(0, 4).equals(Buffer.from('wOF2')));
  assert.doesNotMatch(css, /Source Serif 4|--font-serif/);
});

test('source tag keeps its book icon glued to the first word when the line wraps', () => {
  const chat = read('components/ChatWindow.tsx');
  assert.match(chat, /<span className="md-cite-head"><BookOpen size=\{11\.5\}[^>]*\/>\{head\}<\/span>\{rest\}/);
  assert.equal(property('.markdown-body .md-cite-head', 'white-space'), 'nowrap');
});

test('gambar tabel tanpa tanggal, tabel harga hanya berlabel Hexindoparts.com', () => {
  const image = read('lib/tableImage.ts');
  assert.doesNotMatch(image, /toLocaleDateString/);
  assert.match(image, /const SHOP = 'Hexindoparts\.com'/);
  assert.match(image, /const fromShop = !!table\.querySelector\('\.md-price-col'\)/);
  assert.doesNotMatch(image, /notes|PPN/);
});

test('English price labels get the same table styling as Indonesian ones', () => {
  const chat = read('components/ChatWindow.tsx');
  const status = new RegExp(chat.match(/const PRICE_STATUS_RE = \/(.+)\/i;/)[1], 'i');
  for (const s of ['Belum tersedia', 'Gagal dicek, kirim ulang', 'Situs harga gangguan', 'Ketik PN untuk cek', 'Not available', 'Check failed, please resend', 'Price site unavailable', 'Type the PN to check']) assert.ok(status.test(s), s);
  const heading = new RegExp(read('lib/labelHarga.ts').match(/const PRICE_HEAD_RE = \/(.+)\/i;/)[1], 'i');
  for (const s of ['Harga Normal', 'Harga Promo', 'Normal Price', 'Promo Price', 'Harga Satuan']) {
    assert.equal(heading.exec(s + ' (IDR)')[1], s);
  }
  assert.ok(!heading.test('Harga per jam') && !heading.test('Promo period'));
  assert.ok(status.test('Belum dicek') && status.test('Not checked'));
});

test('only spec and price titles get a bubble, other section titles stay plain', () => {
  const title = '.markdown-body :is(h2, h3).md-data';
  assert.doesNotMatch(css, /:is\(h1, h2, h3\):not\(\.md-step/);
  assert.equal(property(title, 'background'), 'var(--accent-main)');
  assert.equal(property(title, 'color'), '#fff');
  assert.equal(property(title, 'width'), 'fit-content');
  assert.equal(property(title, 'max-width'), '100%');
});

test('heading size, weight and spacing establish a relative hierarchy', () => {
  for (const tag of ['h1', 'h2', 'h3']) assert.equal(property(`.markdown-body ${tag}`, 'font-size'), `var(--chat-${tag})`);
  const base = css.match(/:root \{ --chat-fs: 15px;[^}]+\}/)[0];
  const phone = css.match(/:root \{ --chat-lh: 1\.55;[^}]+\}/)[0];
  const sizes = rules => ['fs', 'h3', 'h2', 'h1'].map(k => parseFloat(rules.match(new RegExp('--chat-' + k + ': ([0-9.]+)px'))[1]));
  assert.deepEqual(sizes(base), [15, 18, 21, 24]);
  assert.deepEqual(sizes(phone + base), [15, 17, 19, 22]);
  const headings = '.markdown-body h1,\n.markdown-body h2,\n.markdown-body h3';
  assert.equal(property(headings, 'font-weight'), '700');
  assert.ok(parseFloat(property(headings, 'margin-top')) > 2 * parseFloat(property(headings, 'margin-bottom')));
  assert.ok(parseFloat(property('.markdown-body > ol > li + li', 'margin-top')) >
    parseFloat(property('.markdown-body ol > li + li', 'margin-top')));
});

test('Gemini-inspired answer styling preserves source book highlight, clean mono numbers, flat table PNs, and icon-only table save', () => {
  const chat = read('components/ChatWindow.tsx');
  assert.equal(property('.markdown-body .md-val', 'background'), undefined);
  assert.match(rule('.markdown-body .md-cite'), /color: var\(--accent-ink\);\s*background: color-mix\(in srgb, var\(--accent-main\) 12%, transparent\)/);
  assert.doesNotMatch(chat, /Salin referensi|Referensi disalin/);
  assert.match(chat, /<BookOpen\b/);
  assert.doesNotMatch(chat, /Ketuk PN untuk salin|<span>Simpan gambar<\/span>/);
  assert.equal(property('.code-copy', 'border-bottom'), undefined);
  assert.equal(property('.markdown-body table code', 'background'), 'transparent');
  assert.equal(property('.markdown-body table code', 'padding'), '0');
  assert.match(rule('.table-wrap-outer'), /border-radius: var\(--r-l\)/);
  assert.match(rule('.markdown-body blockquote'), /border-left: 2\.5px solid/);
  assert.match(rule('.markdown-body tbody tr.md-row-total td'), /border-top: 1px solid var\(--border-strong\)/);
  assert.notEqual(property('.markdown-body hr', 'display'), 'none');
});

test('chat, welcome and voice share page margins and a 760px column', () => {
  assert.match(css, /--chat-content-max: 760px/);
  assert.equal(property('.message-input-bar > div', 'max-width'), 'var(--chat-content-max)');
  assert.equal(property('.chat-messages-list', 'max-width'), 'var(--chat-content-max)');
  assert.match(rule('.chat-messages-list'), /var\(--page-gutter\)/);
  assert.match(rule('.message-input-bar'), /var\(--page-gutter\)/);
  assert.match(rule('.message-input-bar'), /env\(safe-area-inset-bottom\)/);
  for (const name of ['MessageInput', 'LiveVoice']) {
    const source = read('components/' + name + '.tsx');
    assert.match(source, /className="message-input-bar"/);
    assert.doesNotMatch(source, /safe-area-spacer|--input-content-max/);
  }
});

test('composer uses 15px desktop text and 16px on phones', () => {
  const input = read('components/MessageInput.tsx');
  assert.match(input, /font-ui text-\[16px\][^\n]+leading-\[24px\]/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\.composer-surface textarea,\s*\.composer-surface textarea::placeholder \{ font-size: var\(--chat-fs\); \}/);
});

test('surrounding navigation and modal roles stay subordinate to conversation prose', () => {
  const sidebar = read('components/Sidebar.tsx');
  assert.match(sidebar, /className="sb-unit truncate"/);
  assert.doesNotMatch(sidebar, /text-\[11\.5px\]|font-semibold uppercase tracking/);
  assert.match(sidebar, /className="sb-row unit-selector-trigger"/);
  assert.equal(property('.sb-unit', 'font-size'), 'var(--sb-fs)');
  assert.equal(property('.sb-account', 'font-size'), 'var(--sb-fs)');
  assert.equal(property('.sb-head', 'font-size'), undefined);
  assert.equal(property('.history-entry', 'font-size'), undefined);
  assert.doesNotMatch(css, /\.history-entry \{[^}]*font-size/);
  assert.equal(property('.sidebar-font', '--sb-fs'), '14px');
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.sidebar-font \{ --sb-fs: 15px; \}/);
  assert.equal(property('.sidebar-font', '--sb-detail-fs'), 'calc(var(--sb-fs) - 1.5px)');
  assert.equal(property('.sb-row, .sb-head, .history-entry, .sb-bookmark-row', 'font-size'), 'var(--sb-fs)');
  for (const selector of ['.unit-selector-name > span', '.sb-account > span']) {
    assert.equal(property(selector, 'font-size'), 'var(--sb-detail-fs)');
  }
  assert.doesNotMatch(css, /text-transform: uppercase; letter-spacing: 0.07em/);
  assert.equal(property('.sidebar-font', 'font-family'), 'var(--font-ui)');
  assert.match(css, /font-family: 'Google Sans Flex'[^}]*google-sans-flex-latin-v1.woff2/);
  assert.match(sidebar, /sidebar-font/);
  assert.match(read('components/ConfirmDialog.tsx'), /font-heading font-semibold text-\[17px\]/);
  assert.match(read('components/ModelSheet.tsx'), /text-\[17px\] font-heading/);
  assert.match(read('components/ChangePasswordDialog.tsx'), /font-heading font-semibold text-\[17px\]/);
  const help = css.slice(css.indexOf('.help-dialog {'), css.indexOf('.unit-picker-header { display: flex;'));
  assert.ok([...help.matchAll(/(?:font-size: |font: \d+ )(\d+)px/g)].every(m => Number(m[1]) >= 14));
  assert.doesNotMatch(read('components/SupportModal.tsx'), /text-\[\d/);
  assert.equal(property('.topbar-model-name', 'font-size'), '16px');
});

test('table rows remain dense, nowrap and deliberately horizontally scrollable', () => {
  assert.equal(property('.markdown-body table', 'font-size'), 'var(--tbl-fs)');
  assert.match(rule('.markdown-body table'), /width: max-content; min-width: 100%/);
  assert.equal(property('.markdown-table-wrap', 'overflow-x'), 'auto');
  assert.match(css, /\.markdown-body tbody td, \.markdown-body td\.md-text \{ white-space: nowrap; \}/);
  assert.match(css, /\.markdown-body td\.md-long \{ white-space: normal; min-width: 15em; max-width: 20em; \}/);
  assert.equal(property('.markdown-body tbody td.md-long:first-child', 'white-space'), 'normal');
  assert.match(css, /table:not\(\.sticky-pn\) td:is\(\.md-text, \.md-long\) \{ white-space: normal;/);
  assert.equal(property('.markdown-body td:is(.md-text, .md-long):nth-child(n+5):last-child', 'white-space'), 'normal');
  assert.equal(property('.markdown-body table code.code-copy', 'font-size'), 'var(--tbl-fs)');
  assert.equal(property('.markdown-body code', 'font-family'), 'var(--font-mono)');
  assert.equal(property('.markdown-body code', 'font-size'), '1em');
  assert.equal(property('.markdown-body table code', 'font-family'), 'var(--font-mono)');
  assert.equal(property('.markdown-body td.md-num', 'font-family'), 'var(--font-mono)');
  assert.equal(property('.markdown-body td.md-price', 'font-family'), 'var(--font-mono)');
  assert.match(read('components/ChatWindow.tsx'), /overflow-x-hidden/);
});

test('unit model names in AI answers are bold', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'components/ChatWindow.tsx'), 'utf8');
  const m = src.match(/const UNIT_RE = (\/.+\/);/);
  require('node:assert').ok(m, 'UNIT_RE missing');
  const re = eval(m[1]);
  const hits = s => s.split(re).filter((_, i) => i % 2);
  require('node:assert').deepStrictEqual(hits('Periodic Maintenance 1000 jam ZX200-5G:'), ['ZX200-5G']);
  require('node:assert').deepStrictEqual(hits('ZX48U-5A, ZX65USB-5A, ZX138MF-5G, ZW140 dan KCM 60ZV'), ['ZX48U-5A', 'ZX65USB-5A', 'ZX138MF-5G', 'ZW140', 'KCM 60ZV']);
  require('node:assert').deepStrictEqual(hits('PN YA00058283 4ZX200'), []);
  require('node:assert').match(src, /className="md-unit"/);
});
test('opening prose emphasizes the conclusion without promoting sources or later figure segments', () => {
  const lead = ".ai-msg-wrap > .markdown-body:first-child > p:first-child:where(:not(.md-source, .md-result))";
  assert.equal(property(lead, 'color'), 'var(--text-primary)');
  assert.equal(property(`${lead} strong`, 'font-weight'), '700');
  assert.equal(property(lead, 'font-size'), undefined);
});
