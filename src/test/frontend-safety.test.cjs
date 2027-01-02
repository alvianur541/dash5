const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const vm = require('node:vm');
const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');

test('answer footer keeps only feedback, bookmark and time', () => {
  const actions = read('components/ChatWindow.tsx').split('className="ai-actions"')[1].split('</div>')[0];
  assert.equal(actions.match(/<button\b/g)?.length, 3);
  for (const label of ['Respons bagus', 'Respons kurang tepat', 'Simpan ke Bookmark', 'Hapus dari Bookmark', '<time']) {
    assert.ok(actions.includes(label), label);
  }
});

test('startup purges all legacy answer generations without deleting user sessions', () => {
  const entries = new Map(['dash-ans-g10:price', 'dash-ans-g1:old', 'dash-sem:old', 'dash-sessions-user'].map(k => [k, 'data']));
  const context = { module: { exports: {} }, console, localStorage: {
    get length() { return entries.size; }, key: i => [...entries.keys()][i], removeItem: k => entries.delete(k),
  } };
  vm.runInNewContext(transformSync(read('services/cacheGen.ts'), { loader: 'ts', format: 'cjs' }).code, context);
  context.module.exports.purgeStaleAnswerCaches();
  assert.deepEqual([...entries.keys()], ['dash-sessions-user']);
});

test('CSP connect-src lists exact hosts and covers the Live backend', () => {
  const connect = read('../public/_headers').match(/connect-src([^;]+);/)?.[1].trim().split(/\s+/) ?? [];
  assert.ok(!connect.includes('https:') && !connect.includes('wss:') && !connect.some(s => s.includes('*')));
  const live = read('../vite.config.ts').match(/VITE_LIVE_BACKEND_URL.*?'(https:\/\/[^']+)'/)?.[1];
  assert.ok(live, 'Live backend URL not found in vite.config.ts');
  assert.ok(connect.includes(live) && connect.includes(live.replace(/^https:/, 'wss:')));
});

test('CSP allows no inline script and index.html carries none', () => {
  const headers = read('../public/_headers');
  const scriptSrc = headers.match(/script-src([^;]+);/)?.[1] ?? '';
  assert.doesNotMatch(scriptSrc, /unsafe-inline|unsafe-eval/);
  assert.match(headers, /frame-ancestors 'none'/);
  const html = read('../index.html');
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) assert.match(tag, /\bsrc=/);
  assert.match(html, /<script src="\/theme-init\.js"><\/script>/);
  assert.match(read('../public/theme-init.js'), /dash-theme/);
});

test('logout clears the stored Supabase session even when the network sign-out fails', () => {
  const src = read('components/AuthProvider.tsx');
  const logout = src.slice(src.indexOf('const logout'), src.indexOf('setUser(null);', src.indexOf('const logout')));
  const end = src.slice(src.indexOf('async function endSession'), src.indexOf('\n}\n', src.indexOf('async function endSession')));
  assert.match(logout, /await endSession\(user\?\.uid\)/);
  assert.match(end, /clearSyncedHistory\(uid\)/);
  assert.match(end, /signOut\(\)\.catch/);
  assert.match(end, /localStorage\.removeItem/);
  assert.match(end, /sb-\.\+-auth-token/);
});

test('auto logout after 1 hour idle uses the same full sign-out, silently', () => {
  const src = read('components/AuthProvider.tsx');
  assert.match(src, /watchIdle\(\(\) => \{ void logout\(\); \}\)/);
  assert.match(src, /idleExpired\(\)\)\s*await endSession\(session\.user\.id\);/);
  assert.match(src, /if \(!leaving\.current && !idleExpired\(\)\) setSessionEnded\(true\);/);
  assert.doesNotMatch(src, /tidak ada aktivitas/);
});

test('account approval stays behind the pengelola claim set by the server', () => {
  const sidebar = read('components/Sidebar.tsx');
  assert.match(read('components/AuthProvider.tsx'), /pengelola: u\.app_metadata\?\.pengelola === true/);
  assert.match(sidebar, /\{pengelola && <AccountsDialog /);
  assert.match(sidebar, /useAkunGmail\(pengelola\)/);
  assert.match(sidebar, /useState\(\(\) => pengelola && new URLSearchParams/);
  assert.match(read('hooks/useAkunGmail.ts'), /if \(!aktif\) return;/);
});

test('login does not publish shared demo credentials or autofill', () => {
  assert.doesNotMatch(read('components/LoginPage.tsx'), /H000|Demo Account|setDemoTutup/);
});

test('demo password UI guard retains concise copy (not an API security boundary)', () => {
  const dialog = read('components/ChangePasswordDialog.tsx');
  assert.match(dialog, /isDemoAccount/);
  assert.match(dialog, /if \(isDemo\) return/);
  assert.match(dialog, /Akun demo tidak bisa ubah password\./);
  assert.match(read('components/Sidebar.tsx'), /Akun demo tidak bisa ubah password\./);
  assert.doesNotMatch(dialog + read('components/Sidebar.tsx'), /dipakai bersama|bukan pengamanan API/);
});

test('normal demo chat has no obsolete denial or question-cap notice', () => {
  for (const file of ['lib/notice.ts', 'components/Sidebar.tsx', 'components/ChangePasswordDialog.tsx']) {
    assert.doesNotMatch(read(file), /DEMO_LIMIT|DEMO_UNAVAILABLE|10 pertanyaan per hari|demo publik ditunda/i);
  }
});

test('offline sends never auto replay into another account or session', () => {
  assert.doesNotMatch(read('hooks/useChat.ts'), /setQueued|type Queued/);
  assert.doesNotMatch(read('App.tsx'), /terkirim otomatis/);
  assert.match(read('components/MessageInput.tsx'), /if \(!accepted\) return/);
});

test('failed partial answer is removed before a later successful turn can persist it', () => {
  assert.match(read('hooks/useChat.ts'), /filter\(m => m\.id !== assistantId\)/);
});

test('PWA and mobile view are locked against pinch zoom and pull; editable inputs stay 16px', () => {
  assert.match(read('../index.html'), /maximum-scale=1(\.0)?, user-scalable=no/);
  assert.match(read('index.css'), /html \{[^}]*touch-action: pan-x pan-y;/);
  assert.match(read('lib/viewport.ts'), /gesturestart/);
  for (const file of ['LoginPage', 'ChangePasswordDialog']) {
    assert.match(read(`components/${file}.tsx`), /text-\[16px\]/);
  }
  assert.match(read('components/MessageInput.tsx'), /font-ui text-\[16px\]/);
});

test('mobile sidebar drawer is sized by the app container, not the iOS initial containing block', () => {
  assert.match(read('App.tsx'), /<div className="relative flex h-full overflow-hidden/);
});

test('sidebar keeps the unit picker above the searchable, scrollable history', () => {
  const sidebar = read('components/Sidebar.tsx');
  const action = sidebar.indexOf('className="sb-row sb-new-chat"');
  const picker = sidebar.indexOf('sb-unit-selector');
  const list = sidebar.indexOf('className="sb-history-list');
  assert.ok(action > 0 && action < picker && picker < list);
  const search = sidebar.indexOf('aria-label="Cari riwayat"');
  assert.ok(picker < search && search < list);
  assert.doesNotMatch(sidebar.slice(0, picker), /overflow-y-auto/);
  assert.match(sidebar.slice(list), /^className="sb-history-list[^>]*min-h-0 overflow-y-auto overscroll-contain[^>]*aria-label="Daftar riwayat"/);
});

test('sidebar delete appears on hover, keyboard focus or long-press, without an edit mode', () => {
  const sidebar = read('components/Sidebar.tsx');
  const css = read('index.css');
  assert.doesNotMatch(sidebar, /sb-edit|setEditing|'Selesai'/);
  assert.match(sidebar, /\{\.\.\.longPress\('s:' \+ session\.id\)\}/);
  assert.match(sidebar, /if \(pressed\(\)\) return;/);
  assert.match(css, /\.sb-list-row:is\(\.is-revealed, :has\(:focus-visible\)\) \.history-delete \{ opacity: 1/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) \{[^}]*\}[^@]*\.sb-list-row:hover \.history-delete \{ opacity: 1/);
  assert.doesNotMatch(css, /\.history-entry \{[^}]*--sb-indent/);
});

test('sidebar geometry comes from five knobs: one spine, touching rows, mirrored right edge', () => {
  const css = read('index.css');
  const block = css.slice(css.indexOf('.sidebar-font {'), css.indexOf('.sidebar-font svg'));
  const knobs = [...block.matchAll(/--sb-(pad|icon|gap|row|radius): (\d+)px;/g)].map(m => m[1]);
  assert.deepEqual(knobs.slice(0, 5), ['pad', 'icon', 'gap', 'row', 'radius']);
  assert.match(block, /--sb-inset: calc\(\(var\(--sb-row\) - var\(--sb-icon\)\) \/ 2\)/);
  assert.match(block, /--sb-band: calc\(var\(--sb-row\) \+ 2 \* var\(--sb-pad\)\)/);
  assert.match(block, /--sb-section: calc\(var\(--sb-row\) \/ 4\)/);
  assert.match(css, /\(pointer: coarse\) \{\s*\.sidebar-font \{ --sb-row: 44px; \}/);
  assert.match(css, /\.sb-group \{[^}]*gap: 0;/);
  assert.match(css, /\.sb-row, \.sb-head, \.history-entry, \.sb-bookmark-row \{[^}]*min-height: var\(--sb-row\); padding: 0 var\(--sb-inset\); border-radius: var\(--sb-radius\);/);
  assert.match(css, /\.history-delete \{[^}]*right: 0;[^}]*width: var\(--sb-row\); height: var\(--sb-row\)/);
  assert.match(css, /\.sb-avatar \{[^}]*width: var\(--sb-avatar\); height: var\(--sb-avatar\);[^}]*margin-inline: calc\(\(var\(--sb-media\) - var\(--sb-avatar\)\) \/ 2\)/);
  assert.doesNotMatch(css, /\.sb-list-row:hover :is\(\.history-entry, \.sb-bookmark-row\) \{ padding-right/);
  assert.doesNotMatch(css, /sb-new-chat:hover \.sb-new-icon|unit-selector-trigger:hover \.unit-icon/);
});

test('sidebar reload shows only in the installed PWA and sections have no divider', () => {
  const sidebar = read('components/Sidebar.tsx');
  const css = read('index.css');
  assert.match(sidebar, /\{installed && \(\s*<button type="button" onClick=\{onRefresh\}/);
  assert.match(read('lib/standalone.ts'), /display-mode: standalone/);
  assert.doesNotMatch(css, /\.sb-unit-selector::before/);
  assert.match(sidebar, /<Layers size=\{18\}/);
  assert.match(sidebar, /<Icon size=\{18\}/);
  assert.match(sidebar, /<h3 className="sb-day">\{group\.label\}<\/h3>/);
  assert.match(sidebar, /<span className="history-unit">\{session\.model\}<\/span>/);
});

test('a chat pinned to the end stays there when the keyboard, input bar or step pill changes size', () => {
  const chat = read('components/ChatWindow.tsx');
  assert.match(chat, /ro\.observe\(list, \{ box: 'border-box' \}\);\s*ro\.observe\(el\);/);
});

test('swiping works over the open sidebar, and short screens scroll the sidebar as one piece', () => {
  const app = read('App.tsx');
  const mulai = app.indexOf('onTouchStart={onTouchStart}');
  assert.ok(mulai > 0 && mulai < app.indexOf('<Sidebar'));
  assert.match(read('index.css'), /@container sidebar \(max-height: 520px\) \{[\s\S]*?\.sb-content \{ overflow-y: auto;/);
});

test('only voice-originated user messages receive the microphone indicator', () => {
  const input = read('components/MessageInput.tsx');
  const chat = read('components/ChatWindow.tsx');
  const css = read('index.css');
  assert.match(input, /onSendMessage\(combined,[\s\S]*'voice'\)/);
  assert.match(chat, /message\.source === 'voice'/);
  assert.match(chat, /<UserBubble text=\{message\.content\} voice=\{message\.source === 'voice'\} \/>/);
  assert.match(read('components/UserBubble.tsx'), /\{voice && <Mic[^>]*className="voice-message-icon"/);
  assert.match(css, /\.voice-message-icon\s*\{/);
});

test('startup has no logo before React renders the login page', () => {
  assert.match(read('../index.html'), /<div id="root">\s*<\/div>/);
});

test('Lighthouse: ARD manifest valid, login button LANDCROS orange, login logo responsive and preloaded', () => {
  const ard = JSON.parse(read('../public/.well-known/ard.json'));
  assert.ok(Array.isArray(ard.entries));
  const login = read('components/LoginPage.tsx');
  assert.match(login, /login-submit[^"]*bg-\[var\(--accent-main\)\][^"]*text-white font-bold[^"]*text-\[18px\]/);
  const init = read('../public/theme-init.js');
  assert.match(init, /rel = 'preload'/);
  assert.match(init, /\/landcros-logo-v1\.svg/);
  assert.ok(readFileSync(path.join(__dirname, '..', '../public/landcros-logo-v1.svg')).length < 16384);
});

test('sidebar keeps the signed-in name while the logout animation closes it', () => {
  const sidebar = read('components/Sidebar.tsx');
  assert.match(sidebar, /const \{ user: authUser, logout \} = useAuth\(\);/);
  assert.match(sidebar, /if \(authUser\) lastUser\.current = authUser;/);
  assert.match(sidebar, /const user = authUser \?\? lastUser\.current;/);
});
