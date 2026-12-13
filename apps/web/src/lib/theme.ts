import { useState } from 'react';

export type Theme = 'light' | 'dark';

function current(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/** Motyw: domyślnie systemowy; wybór użytkownika zapamiętany na tym urządzeniu. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(current);
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('theme', next);
    } catch {
      /* tryb prywatny: wybór nie zostanie zapamiętany */
    }
    setTheme(next);
  };
  return { theme, toggle };
}
