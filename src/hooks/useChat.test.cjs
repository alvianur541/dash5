const { test } = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const vm = require('node:vm');
const path = require('node:path');

async function harness(over = {}) {
  let slot = 0;
  const slots = [], effects = [], requests = [], saved = [];
  const fixture = {
    useRef(value) { const i = slot++; return slots[i] ??= { current: value }; },
    useState(value) { const i = slot++; if (!(i in slots)) slots[i] = value; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useCallback(fn, deps) { const i = slot++; if (!slots[i] || deps.some((d, n) => d !== slots[i].deps[n])) slots[i] = { fn, deps }; return slots[i].fn; },
    useEffect(fn, deps) { const i = slot++; if (!slots[i] || deps.some((d, n) => d !== slots[i][n])) { slots[i] = deps; effects.push(fn); } },
    response: { text: 'fixture' },
    fetchSessionData(id) { return new Promise(resolve => requests.push({ id, resolve })); },
    saveSession(_userId, _sessionId, _model, messages, title) { saved.push({ messages, title }); return []; },
    ...over,
  };
  const stubs = {
    react: 'export const {useRef,useState,useCallback,useEffect}=globalThis.fixture;',
    '../services/supabase': 'export const fetchSessionData=globalThis.fixture.fetchSessionData; export const fetchUserSessionList=async()=>globalThis.fixture.remote ?? null; export const saveOrUpdateChatSession=()=>{}; export const deleteChatSession=()=>{}; export const deleteAllChatSessions=async()=>true;',
    '../services/ai': 'export const warmupProxy=()=>{}; export const generateResponse=async()=>globalThis.fixture.response; export const generateResponseStream=async()=>globalThis.fixture.response;',
    '../services/storage': 'export const loadSessionData=()=>null; export const loadSessionList=()=>globalThis.fixture.localList ?? []; export const replaceSessionList=(...a)=>globalThis.fixture.replaceSessionList?.(...a); export const loadSessionTombstones=()=>({}); export const pendingClearAt=()=>0; export const saveSession=globalThis.fixture.saveSession; export const deleteSessionData=()=>{}; export const deleteAllSessionData=()=>{}; export const listKey=()=>"fixture"; export const addSessionTombstones=()=>{}; export const setPendingClear=()=>{}; export const clearPendingClear=()=>{};',
    '../lib/onForeground': 'export const onForeground=()=>()=>{};',
  };
  const compiled = await build({ entryPoints: [path.join(__dirname, 'useChat.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'fixtures', setup(b) {
    b.onResolve({ filter: /.*/ }, args => args.path in stubs ? { path: args.path, namespace: 'fixture' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: stubs[args.path] }));
  } }] });
  globalThis.fixture = fixture;
  const ctx = { module: { exports: {} }, fixture, DOMException, console, AbortController, setTimeout, clearTimeout, crypto: require('node:crypto'), performance, document: { hidden: true }, navigator: { onLine: true }, localStorage: fixture.localStorage ?? { setItem() {} } };
  vm.runInNewContext(compiled.outputFiles[0].text, ctx);
  const user = { uid: 'fixture-user' };
  const render = () => { slot = 0; const hook = ctx.module.exports.useChat(user, true); while (effects.length) effects.shift()(); return hook; };
  render();
  return { render, requests, saved, fixture };
}

test('visible completed answer preserves the same persisted message ID', async () => {
  const h = await harness();
  assert.equal(h.render().handleSendMessage('Jelaskan konsep belajar'), true);
  for (let i = 0; i < 100 && !h.saved.length; i++) await new Promise(r => setTimeout(r, 5));
  await new Promise(r => setTimeout(r, 5));
  const visible = h.render().messages.find(m => m.role === 'assistant');
  const persisted = h.saved[0]?.messages.find(m => m.role === 'assistant');
  assert.ok(visible); assert.ok(persisted);
  assert.equal(visible.id, persisted.id);
  assert.equal(visible.content, persisted.content);
});

test('recorded STT source survives in the visible and persisted user message', async () => {
  const h = await harness();
  assert.equal(h.render().handleSendMessage('Cek pilot pressure', undefined, 'voice'), true);
  for (let i = 0; i < 100 && !h.saved.length; i++) await new Promise(r => setTimeout(r, 5));
  const visible = h.render().messages.find(m => m.role === 'user');
  const persisted = h.saved[0]?.messages.find(m => m.role === 'user');
  assert.equal(visible?.source, 'voice');
  assert.equal(persisted?.source, 'voice');
});

test('follow-up message preserves first user prompt as session title', async () => {
  const h = await harness();
  assert.equal(h.render().handleSendMessage('Berapa part number seal kit swing motor?'), true);
  for (let i = 0; i < 100 && h.saved.length < 1; i++) await new Promise(r => setTimeout(r, 5));
  h.render();
  assert.equal(h.render().handleSendMessage('harganya?'), true);
  for (let i = 0; i < 100 && h.saved.length < 2; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(h.saved[0].title, 'Berapa part number seal kit swing motor?');
  assert.equal(h.saved[1].title, 'Berapa part number seal kit swing motor?');
});

test('A to B to A navigation rejects the first stale A response', async () => {
  const h = await harness();
  const oldA = h.render().handleSelectSession('A');
  h.render();
  const b = h.render().handleSelectSession('B');
  h.render();
  const newA = h.render().handleSelectSession('A');
  h.render();
  h.requests[2].resolve({ model: 'ZX200-5G', messages: [{ id: 'fresh', content: 'fresh fixture' }] });
  await newA;
  h.render();
  h.requests[0].resolve({ model: 'ZW140', messages: [{ id: 'stale', content: 'stale fixture' }] });
  await oldA;
  assert.equal(h.render().messages[0].id, 'fresh');
  assert.equal(h.render().selectedModel, 'ZX200-5G');
  h.requests[1].resolve(null);
  await b;
});

test('session deleted on another device closes instead of showing a stale local copy', async () => {
  const h = await harness();
  const p = h.render().handleSelectSession('A');
  h.render();
  h.requests[0].resolve('gone');
  await p;
  const hook = h.render();
  assert.equal(hook.currentSessionId, null);
  assert.equal(hook.messages.length, 0);
  assert.match(hook.error, /dihapus di perangkat lain/);
});

test('daftar riwayat di layar tetap mengikuti server walau penyimpanan lokal penuh', async () => {
  const quota = () => { throw new DOMException('full', 'QuotaExceededError'); };
  const h = await harness({
    localList: [{ id: 'lama', title: 'dihapus di HP lain', model: 'ZX200-5G', updatedAt: 1 }],
    remote: [{ id: 'baru', title: 'masih ada', model: 'ZX200-5G', updatedAt: 2 }],
    replaceSessionList: quota,
    localStorage: { setItem: quota, getItem: () => null, removeItem() {} },
  });
  assert.equal(h.render().sessionList.length, 1, 'awal: daftar lokal lama tampil dulu');
  for (let i = 0; i < 50 && h.render().sessionList[0]?.id === 'lama'; i++) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual([...h.render().sessionList.map(s => s.id)], ['baru'], 'sesudah sinkron: sesi yang dihapus di perangkat lain hilang dari layar');
});
