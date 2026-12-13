import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshImport } from '../src/lib/freshImport';

describe('freshImport (plik z poprzedniego wdrożenia)', () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  afterEach(() => {
    sessionStorage.clear();
    reload.mockClear();
  });

  it('udany import czyści znacznik i nie przeładowuje', async () => {
    sessionStorage.setItem('panel:stale-chunk-reload', '1');
    await expect(freshImport(async () => 'ok')).resolves.toBe('ok');
    expect(sessionStorage.getItem('panel:stale-chunk-reload')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('pierwszy błąd przeładowuje stronę raz, drugi już zgłasza błąd (bez pętli)', async () => {
    const fail = () => Promise.reject(new TypeError('Importing a module script failed.'));
    void freshImport(fail);
    await Promise.resolve();
    await Promise.resolve();
    expect(reload).toHaveBeenCalledTimes(1);
    await expect(freshImport(fail)).rejects.toThrow('Importing a module script failed.');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
