// Restored the shared preference without requiring executable inline HTML.
try {
  const saved = localStorage.getItem('user-theme');
  const systemLight = window.matchMedia('(prefers-color-scheme: light)').matches;
  const theme = saved === 'light' || saved === 'dark' ? saved : systemLight ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'light' ? '#f3f4f7' : '#0c1018');
} catch {
  const theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}
