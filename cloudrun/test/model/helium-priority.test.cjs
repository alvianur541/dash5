const { execFileSync } = require('node:child_process');
const { suite } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('Helium Priority → Flash Standard');
  const probe = `
    const assert = require('node:assert/strict');
    const { MODEL_CHAIN, callProxyStream, runWithDeps, mockDeps, BODY, USAGE, biayaPanggilan } = require('./test/helpers.cjs');
    const { vertexFetch } = require('./server/upstream');
    const models = ['gemini-helium', 'gemini-3.8-flash'];
    assert.deepEqual(MODEL_CHAIN, models);
    const seen = [];
    const urls = [];
    let statuses = [429, 429, 200];
    global.fetch = async (url, opts) => {
      seen.push([opts.headers['X-Vertex-AI-LLM-Request-Type'], opts.headers['X-Vertex-AI-LLM-Shared-Request-Type']]);
      urls.push(url);
      return new Response('{}', { status: statuses.shift() ?? 200 });
    };
    const { d } = mockDeps([[{ error: 'busy', code: 429 }], [{ text: 'OK.', live: true, usageMetadata: USAGE, finishReason: 'STOP' }]]);
    const stream = d.stream;
    const calls = [];
    d.stream = async (body, model, cb) => {
      calls.push(model);
      const res = await vertexFetch(model, body, { stream: true, label: 'test' });
      if (calls.length <= 2) {
        assert.equal(res.status, model === models[0] ? 429 : 200);
        assert.ok(body.contents.at(-1).parts[0].text.includes(model === models[0] ? 'Gemini Helium' : 'Gemini 3.8 Flash'));
      }
      return stream(body, model, cb);
    };
    runWithDeps(d, async () => {
      const tagged = { ...BODY, contents: [{ role: 'user', parts: [{ text: '[Teknisi: Uji | 12:00 WIB | Model AI: Gemini Helium | Test]' }] }] };
      assert.equal(await callProxyStream(tagged, () => {}), 'OK.');
      assert.ok(tagged.contents[0].parts[0].text.includes('Gemini Helium'));
      assert.deepEqual(calls, models);
      assert.equal(d.meta.fallbackTo, models[1]);
      assert.equal(d.meta.fallbackSebab, '429');
      assert.deepEqual(seen, [['shared', 'priority'], ['shared', 'priority'], [undefined, undefined]]);
      const us = 'https://aiplatform.us.rep.googleapis.com/v1/projects/test/locations/us/';
      const globalUrl = 'https://aiplatform.googleapis.com/v1/projects/test/locations/global/';
      assert.ok(urls[0].startsWith(us) && urls[1].startsWith(globalUrl) && urls[2].includes('gemini-3.8-flash:'));
      const send = signal => vertexFetch(models[0], BODY, { stream: true, label: 'test', signal });
      statuses = [429, 200];
      assert.equal((await send()).status, 200);
      assert.equal(urls.length, 5);
      statuses = [503];
      assert.equal((await send()).status, 503);
      assert.equal(urls.length, 6);
      await assert.rejects(send(AbortSignal.abort()));
      assert.equal(urls.length, 6);
      assert.ok(Math.abs(biayaPanggilan(models[0], 1e6, 1e6, 0, 'ON_DEMAND_PRIORITY', 'us') - 17.82) < 1e-8);
      const next = { ...d, meta: {} };
      await runWithDeps(next, () => callProxyStream(BODY, () => {}));
      assert.deepEqual(calls, [...models, models[0]]);
      assert.equal(urls.length, 7);
      assert.ok(urls.at(-1).startsWith(us));
      assert.equal(next.meta.fallbackTo, undefined);
      assert.deepEqual(seen.at(-1), ['shared', 'priority']);
      const empty = { ...d, meta: {}, stream: async (body, model, cb) => {
        calls.push(model);
        if (model === models[1]) return stream(body, model, cb);
      } };
      await runWithDeps(empty, () => callProxyStream(BODY, () => {}));
      assert.equal(empty.meta.fallbackSebab, 'hang');
      await runWithDeps({ ...d, meta: {} }, () => callProxyStream(BODY, () => {}));
      assert.deepEqual(calls.slice(-3), [...models, models[0]]);
      assert.equal(biayaPanggilan(models[0], 1e6, 0, 1e6, 'ON_DEMAND_PRIORITY'), 0.135);
      assert.equal(biayaPanggilan(models[0], 0, 1e6, 0, 'ON_DEMAND_PRIORITY'), 13.5);
      assert.equal(biayaPanggilan(models[0], 1e6, 0, 0, 'ON_DEMAND'), 1.5);
    }).catch(e => { console.error(e); process.exitCode = 1; });
  `;
  const env = { ...process.env, GOOGLE_CLOUD_PROJECT: 'test', VERTEX_API_KEY: 'test', GEMINI_PROVIDER: 'vertex',
    VERTEX_MODEL: 'gemini-helium', FALLBACK_MODELS: 'gemini-3.8-flash', VERTEX_PRIORITY: 'on' };
  try {
    execFileSync(process.execPath, ['-e', probe], { cwd: require('node:path').join(__dirname, '../..'), env, stdio: 'pipe' });
    t(true, '429 switches to Standard; cost follows served tier');
  } catch (e) { console.error(e.stderr?.toString()); t(false, 'Helium Priority fallback'); }
  return done();
};
