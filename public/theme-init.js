(function () {
  var hour = new Date().getHours();
  var t = hour >= 6 && hour < 17 ? 'light' : 'dark';
  try {
    var saved = localStorage.getItem('dash-theme');
    if (saved === 'light' || saved === 'dark') t = saved;
  } catch (e) {}
  document.documentElement.classList.add(t + '-theme');
  var color = t === 'light' ? '#FAF9F5' : '#0B0B0D';
  document.documentElement.style.backgroundColor = color;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', color);
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content =
    t === 'light' ? 'default' : 'black-translucent';
})();
