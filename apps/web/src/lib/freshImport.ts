/**
 * Leniwe ładowanie modułu odporne na wdrożenie w trakcie pracy: każde wdrożenie zmienia nazwy
 * plików w /assets i usuwa stare, więc karta otwarta wcześniej nie znajdzie pliku
 * („Importing a module script failed”). Wtedy raz przeładowujemy stronę, co pobiera nową wersję.
 * Znacznik w sessionStorage chroni przed pętlą, gdyby plik naprawdę był niedostępny.
 */
const KEY = 'panel:stale-chunk-reload';

export function freshImport<T>(load: () => Promise<T>): Promise<T> {
  return load().then(
    (module) => {
      sessionStorage.removeItem(KEY);
      return module;
    },
    (err: unknown) => {
      if (sessionStorage.getItem(KEY)) throw err;
      sessionStorage.setItem(KEY, '1');
      window.location.reload();
      return new Promise<T>(() => {}); // strona i tak się przeładowuje
    },
  );
}
