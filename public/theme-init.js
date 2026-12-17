(function () {
  var hour = new Date().getHours();
  var t = hour >= 6 && hour < 17 ? 'light' : 'dark';
  try {
    var saved = localStorage.getItem('dash-theme');
    if (saved === 'light' || saved === 'dark') t = saved;
  } catch (e) {}
  document.documentElement.style.colorScheme = t;
  document.documentElement.classList.add(t + '-theme');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#FAF9F5' : '#0B0B0D');
  var masuk = false;
  try { for (var i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token$/.test(localStorage.key(i) || '')) { masuk = true; break; } } catch (e) {}
  if (masuk) return;
  var logo = '/hexindo-logo-3d-' + t;
  var link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.href = logo + '-v2.webp';
  link.setAttribute('imagesrcset', logo + '-512-v2.webp 512w, ' + logo + '-v2.webp 900w');
  link.setAttribute('imagesizes', '(max-width: 341px) 75vw, 256px');
  link.setAttribute('fetchpriority', 'high');
  document.head.appendChild(link);
})();
