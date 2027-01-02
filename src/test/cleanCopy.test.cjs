const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('No decorative separators in chat, voice, figure and demo copy', () => {
  for (const name of ['MessageInput', 'LiveVoice', 'FigureStrip', 'VideoDemoLink']) {
    const text = readFileSync(join(__dirname, '../components', name + '.tsx'), 'utf8');
    assert.equal(/[—✨🚀]/u.test(text), false, name);
  }
});
