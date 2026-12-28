import { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'campusconnect-theme';

function resolveInitialTheme(defaultTheme) {
  if (defaultTheme === 'dark' || defaultTheme === 'light') return defaultTheme;
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch {
      // ignore storage errors
    }
  }
  return 'light';
}

export function ThemeProvider({ children, defaultTheme = null }) {
  const [theme, setTheme] = useState(() => resolveInitialTheme(defaultTheme));

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        // ignore storage errors
      }
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme === 'dark', setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}

export function useOptionalTheme() {
  const ctx = useContext(ThemeContext);
  if (ctx) return ctx;
  const current =
    typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark'
      ? 'dark'
      : 'light';
  return {
    theme: current,
    isDark: current === 'dark',
    setTheme: null,
    toggleTheme: null
  };
}
