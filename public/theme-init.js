(function () {
  var t = 'dark';
  try {
    var saved = localStorage.getItem('dash-theme-v2');
    if (saved === 'light' || saved === 'dark') t = saved;
  } catch (e) {}
  document.documentElement.style.colorScheme = t;
  document.documentElement.classList.add(t + '-theme');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#FFFFFF' : '#0B0B0D');
  var masuk = false;
  try { for (var i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token$/.test(localStorage.key(i) || '')) { masuk = true; break; } } catch (e) {}
  if (masuk) return;
  var link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.href = '/landcros-logo-v1.svg';
  link.setAttribute('fetchpriority', 'high');
  document.head.appendChild(link);
})();
