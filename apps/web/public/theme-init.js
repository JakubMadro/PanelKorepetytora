// Ustawia motyw przed pierwszym malowaniem (bez mignięcia jasnego tła). Plik zewnętrzny,
// bo Content-Security-Policy nie pozwala na skrypty inline.
(function () {
  try {
    var t = localStorage.getItem('theme');
    var dark = t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.classList.toggle('dark', dark);
  } catch {
    // brak dostępu do localStorage: zostaje motyw systemowy
  }
})();
