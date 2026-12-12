import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useColorScheme, Appearance } from 'react-native';
import { Colors } from './colors';
import { StorageService } from '../services/storage';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface ThemeContextType {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  isDark: boolean;
  colors: typeof Colors.dark;
}

const THEME_STORAGE_KEY = 'otb_app_theme_mode';

const ThemeContext = createContext<ThemeContextType>({
  themeMode: 'system',
  setThemeMode: async () => {},
  isDark: true,
  colors: Colors.dark
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState<ThemeMode>('system');
  const themeModeRef = React.useRef<ThemeMode>('system');
  const [activeScheme, setActiveScheme] = useState<'light' | 'dark'>(() => {
    const initial = Appearance.getColorScheme() || systemScheme;
    return initial === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    let mounted = true;
    // 1. Load user's saved preference from Storage once on boot (defaults to phone system setting)
    StorageService.getItem(THEME_STORAGE_KEY).then(saved => {
      if (!mounted) return;
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        themeModeRef.current = saved as ThemeMode;
        setThemeModeState(saved as ThemeMode);
        if (saved === 'light' || saved === 'dark') {
          setActiveScheme(saved);
        } else {
          const sys = Appearance.getColorScheme() || systemScheme;
          setActiveScheme(sys === 'light' ? 'light' : 'dark');
        }
      }
    });

    // 2. React immediately to OS-level phone light/dark changes
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      if (themeModeRef.current === 'system') {
        setActiveScheme(colorScheme === 'light' ? 'light' : 'dark');
      }
    });

    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    themeModeRef.current = themeMode;
    if (themeMode === 'system') {
      const current = Appearance.getColorScheme() || systemScheme;
      setActiveScheme(current === 'light' ? 'light' : 'dark');
    } else {
      setActiveScheme(themeMode);
    }
  }, [themeMode, systemScheme]);

  const setThemeMode = async (mode: ThemeMode) => {
    setThemeModeState(mode);
    await StorageService.setItem(THEME_STORAGE_KEY, mode);
    if (mode === 'system') {
      const current = Appearance.getColorScheme() || systemScheme;
      setActiveScheme(current === 'light' ? 'light' : 'dark');
    } else {
      setActiveScheme(mode);
    }
  };

  const isDark = activeScheme === 'dark';
  const colors = useMemo(() => (isDark ? Colors.dark : Colors.light), [isDark]);

  const value = useMemo(
    () => ({
      themeMode,
      setThemeMode,
      isDark,
      colors
    }),
    [themeMode, isDark, colors]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
