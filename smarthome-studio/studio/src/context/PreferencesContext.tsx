import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLanguageMeta, getTranslations, LanguageCode, TranslationBundle } from '../i18n';
import {
  BackgroundId,
  DEFAULT_PREFERENCES,
  GlassLevel,
  loadStoredPreferences,
  saveStoredPreferences,
  StudioPreferences,
  THEME_CONFIGS,
  ThemeConfig,
  ThemeId,
} from '../theme/themeConfig';

interface PreferencesContextValue {
  prefs: StudioPreferences;
  t: TranslationBundle;
  themeSpec: ThemeConfig;
  setTheme: (theme: ThemeId) => void;
  setBackground: (background: BackgroundId) => void;
  setLanguage: (language: LanguageCode) => void;
  setGlassLevel: (glassLevel: GlassLevel) => void;
  setReducedMotion: (reducedMotion: boolean) => void;
  resetPreferences: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<StudioPreferences>(() => loadStoredPreferences());

  const themeSpec = THEME_CONFIGS[prefs.theme];
  const t = useMemo(() => getTranslations(prefs.language), [prefs.language]);

  useEffect(() => {
    saveStoredPreferences(prefs);

    const root = document.documentElement;
    root.dataset.theme = prefs.theme;
    root.dataset.background = prefs.background;
    root.dataset.glass = prefs.glassLevel;
    root.dataset.motion = prefs.reducedMotion ? 'reduced' : 'live';
    root.lang = prefs.language;
    root.dir = getLanguageMeta(prefs.language).dir;

    if (themeSpec.isLight) {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }

    document.title = t.meta.appTitle;
  }, [prefs, themeSpec.isLight, t.meta.appTitle]);

  const setTheme = useCallback((theme: ThemeId) => {
    setPrefs((prev) => ({ ...prev, theme }));
  }, []);

  const setBackground = useCallback((background: BackgroundId) => {
    setPrefs((prev) => ({ ...prev, background }));
  }, []);

  const setLanguage = useCallback((language: LanguageCode) => {
    setPrefs((prev) => ({ ...prev, language }));
  }, []);

  const setGlassLevel = useCallback((glassLevel: GlassLevel) => {
    setPrefs((prev) => ({ ...prev, glassLevel }));
  }, []);

  const setReducedMotion = useCallback((reducedMotion: boolean) => {
    setPrefs((prev) => ({ ...prev, reducedMotion }));
  }, []);

  const resetPreferences = useCallback(() => {
    setPrefs(DEFAULT_PREFERENCES);
  }, []);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      prefs,
      t,
      themeSpec,
      setTheme,
      setBackground,
      setLanguage,
      setGlassLevel,
      setReducedMotion,
      resetPreferences,
    }),
    [
      prefs,
      t,
      themeSpec,
      setTheme,
      setBackground,
      setLanguage,
      setGlassLevel,
      setReducedMotion,
      resetPreferences,
    ]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
