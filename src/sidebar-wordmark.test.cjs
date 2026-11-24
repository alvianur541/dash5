const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const css = readFileSync(path.join(__dirname, 'index.css'), 'utf8');
for (const [component, className, requiredWidth] of [
  ['LoginPage', 'login-logo', 256 * 3],
  ['Sidebar', 'sidebar-wordmark', Math.ceil(18 * 229 / 44 * 3)],
]) {
  test(component + ' has matching intrinsic dimensions for its light and dark artwork', () => {
    const source = readFileSync(path.join(__dirname, 'components', component + '.tsx'), 'utf8');
    const logos = [...source.matchAll(/<img\b[^>]*>/g)].map(match => match[0])
      .filter(tag => tag.includes('className="' + className + '"'));
    assert.equal(logos.length, 1);
    const tag = logos[0];
    const width = Number(tag.match(/width=\{(\d+)\}/)[1]);
    const nativeHeight = Number(tag.match(/height=\{(\d+)\}/)[1]);
    const files = [...tag.matchAll(/'(\/hexindo-[^']+-(light|dark)-v\d+\.webp)'/g)];
    assert.deepEqual(files.map(match => match[2]).sort(), ['dark', 'light']);
    for (const [, file] of files) {
      const webp = readFileSync(path.join(__dirname, '../public', file));
      assert.equal(webp.toString('ascii', 12, 16), 'VP8X');
      assert.ok(webp[20] & 0x10, 'wordmark has transparency');
      assert.equal(webp.readUIntLE(24, 3) + 1, width);
      assert.equal(webp.readUIntLE(27, 3) + 1, nativeHeight);
    }
    assert.ok(width >= requiredWidth, 'enough native pixels at 3x display density');
    if (component === 'Sidebar') {
      assert.match(css, /\.sidebar-wordmark \{[^}]*height: 18px/);
      assert.equal(width / nativeHeight, 229 / 44);
    }
  });
}
