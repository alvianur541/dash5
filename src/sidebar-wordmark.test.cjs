const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const css = readFileSync(path.join(__dirname, 'index.css'), 'utf8');
for (const [component, className, requiredWidth] of [
  ['LoginPage', 'login-logo', 256 * 3],
  ['Sidebar', 'sidebar-wordmark', Math.ceil(18 * 229 / 44 * 3)],
]) {
  test(component + ' uses the same transparent artwork and intrinsic size in both themes', () => {
    const source = readFileSync(path.join(__dirname, 'components', component + '.tsx'), 'utf8');
    const logos = [...source.matchAll(/<img\b[^>]*>/g)].map(match => match[0])
      .filter(tag => tag.includes('className="' + className + '"'));
    assert.equal(logos.length, 1);
    const tag = logos[0];
    const [, file] = tag.match(/src="(\/hexindo-[^"]+\.webp)"/);
    const webp = readFileSync(path.join(__dirname, '../public', file));
    assert.equal(webp.toString('ascii', 12, 16), 'VP8X');
    assert.ok(webp[20] & 0x10, 'wordmark has transparency');
    const width = webp.readUIntLE(24, 3) + 1;
    const nativeHeight = webp.readUIntLE(27, 3) + 1;
    assert.ok(width >= requiredWidth, 'enough native pixels at 3x display density');
    assert.equal(Number(tag.match(/width=\{(\d+)\}/)[1]), width);
    assert.equal(Number(tag.match(/height=\{(\d+)\}/)[1]), nativeHeight);
    if (component === 'Sidebar') {
      assert.match(css, /\.sidebar-wordmark \{[^}]*height: 18px/);
      assert.equal(width / nativeHeight, 229 / 44);
    }
    assert.match(file, /-v\d+\.webp$/, 'new artwork needs a cache-safe filename');
  });
}
