const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const css = readFileSync(path.join(__dirname, 'index.css'), 'utf8');
const sidebar = readFileSync(path.join(__dirname, 'components/Sidebar.tsx'), 'utf8');

test('sidebar wordmarks have enough native pixels for a 3x phone without changing the box', () => {
  const height = Number(css.match(/\.sidebar-wordmark \{[^}]*height: (\d+)px/)[1]);
  assert.equal(height, 18);
  const files = [...sidebar.matchAll(/'(\/hexindo-wordmark[^']*\.webp)'/g)].map(match => match[1]);
  assert.equal(new Set(files).size, 2, 'provide a wordmark for each theme');
  for (const file of files) {
    const webp = readFileSync(path.join(__dirname, '../public', file));
    assert.equal(webp.toString('ascii', 12, 16), 'VP8X');
    assert.ok(webp[20] & 0x10, 'wordmark has transparency');
    const width = webp.readUIntLE(24, 3) + 1;
    const nativeHeight = webp.readUIntLE(27, 3) + 1;
    assert.ok(nativeHeight >= height * 3, `${file}: ${nativeHeight}px cannot supply ${height * 3}px at 3x`);
    assert.equal(width / nativeHeight, 229 / 44, 'preserve the original wordmark element aspect ratio');
    assert.match(file, /-v\d+\.webp$/, 'new artwork needs a cache-safe filename');
  }
});
