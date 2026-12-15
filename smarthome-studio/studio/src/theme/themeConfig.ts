import { LanguageCode } from '../i18n/types';

export type ThemeId =
  | 'cyber-neon'
  | 'emerald-net'
  | 'amber-forge'
  | 'crimson-pulse'
  | 'arctic-cobalt'
  | 'ivory-daylight';

export type BackgroundId =
  | 'lava-lamp'
  | 'cyber-net'
  | 'aurora-waves'
  | 'starfield-warp'
  | 'clean-obsidian';

export type GlassLevel = 'subtle' | 'frosted' | 'crisp';

export interface StudioPreferences {
  theme: ThemeId;
  background: BackgroundId;
  language: LanguageCode;
  glassLevel: GlassLevel;
  reducedMotion: boolean;
}

export const DEFAULT_PREFERENCES: StudioPreferences = {
  theme: 'cyber-neon',
  background: 'lava-lamp',
  language: 'en',
  glassLevel: 'frosted',
  reducedMotion: false,
};

export const PREFERENCES_STORAGE_KEY = 'simstudio_preferences_v1';

export interface ThemeConfig {
  id: ThemeId;
  isLight: boolean;
  swatchPrimary: string;
  swatchSecondary: string;
  swatchBg: string;
  accentHex: string;
  secondaryHex: string;
  canvasBgHex: string;
  canvasGridHex: string;
  canvasMajorGridHex: string;
  roomFillHex: string;
  roomFillSelectedHex: string;
  threeBgHex: string;
  threeFogHex: string;
  threeGridPrimaryHex: string;
  threeGridSecondaryHex: string;
  accentTextClass: string;
  accentBorderClass: string;
  accentSoftBgClass: string;
  primaryBtnClass: string;
  navActiveClass: string;
  chipActiveClass: string;
}

export const THEME_CONFIGS: Record<ThemeId, ThemeConfig> = {
  'cyber-neon': {
    id: 'cyber-neon',
    isLight: false,
    swatchPrimary: '#22d3ee',
    swatchSecondary: '#d946ef',
    swatchBg: '#060913',
    accentHex: '#22d3ee',
    secondaryHex: '#e879f9',
    canvasBgHex: '#070b15',
    canvasGridHex: 'rgba(34, 211, 238, 0.08)',
    canvasMajorGridHex: 'rgba(217, 70, 239, 0.14)',
    roomFillHex: 'rgba(15, 23, 42, 0.42)',
    roomFillSelectedHex: 'rgba(8, 51, 68, 0.50)',
    threeBgHex: '#070b16',
    threeFogHex: '#070b16',
    threeGridPrimaryHex: '#22d3ee',
    threeGridSecondaryHex: '#1e293b',
    accentTextClass: 'text-cyan-300',
    accentBorderClass: 'border-cyan-400/50',
    accentSoftBgClass: 'bg-cyan-500/15',
    primaryBtnClass:
      'bg-cyan-400 text-slate-950 hover:bg-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.45)]',
    navActiveClass:
      'bg-cyan-500/15 text-cyan-200 border-cyan-400/55 shadow-[0_0_16px_rgba(34,211,238,0.28)]',
    chipActiveClass:
      'bg-cyan-500/20 text-cyan-200 border-cyan-400/60 shadow-[0_0_12px_rgba(34,211,238,0.25)]',
  },
  'emerald-net': {
    id: 'emerald-net',
    isLight: false,
    swatchPrimary: '#10b981',
    swatchSecondary: '#2dd4bf',
    swatchBg: '#04110c',
    accentHex: '#34d399',
    secondaryHex: '#2dd4bf',
    canvasBgHex: '#04120d',
    canvasGridHex: 'rgba(16, 185, 129, 0.10)',
    canvasMajorGridHex: 'rgba(45, 212, 191, 0.16)',
    roomFillHex: 'rgba(6, 28, 22, 0.42)',
    roomFillSelectedHex: 'rgba(6, 78, 59, 0.50)',
    threeBgHex: '#04120d',
    threeFogHex: '#04120d',
    threeGridPrimaryHex: '#34d399',
    threeGridSecondaryHex: '#113026',
    accentTextClass: 'text-emerald-300',
    accentBorderClass: 'border-emerald-400/50',
    accentSoftBgClass: 'bg-emerald-500/15',
    primaryBtnClass:
      'bg-emerald-400 text-slate-950 hover:bg-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.45)]',
    navActiveClass:
      'bg-emerald-500/15 text-emerald-200 border-emerald-400/55 shadow-[0_0_16px_rgba(16,185,129,0.28)]',
    chipActiveClass:
      'bg-emerald-500/20 text-emerald-200 border-emerald-400/60 shadow-[0_0_12px_rgba(16,185,129,0.25)]',
  },
  'amber-forge': {
    id: 'amber-forge',
    isLight: false,
    swatchPrimary: '#f59e0b',
    swatchSecondary: '#fb7185',
    swatchBg: '#120b05',
    accentHex: '#fbbf24',
    secondaryHex: '#fb923c',
    canvasBgHex: '#120c06',
    canvasGridHex: 'rgba(245, 158, 11, 0.09)',
    canvasMajorGridHex: 'rgba(249, 115, 22, 0.16)',
    roomFillHex: 'rgba(32, 20, 10, 0.44)',
    roomFillSelectedHex: 'rgba(120, 53, 15, 0.50)',
    threeBgHex: '#110b05',
    threeFogHex: '#110b05',
    threeGridPrimaryHex: '#f59e0b',
    threeGridSecondaryHex: '#362210',
    accentTextClass: 'text-amber-300',
    accentBorderClass: 'border-amber-400/50',
    accentSoftBgClass: 'bg-amber-500/15',
    primaryBtnClass:
      'bg-amber-400 text-slate-950 hover:bg-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.45)]',
    navActiveClass:
      'bg-amber-500/15 text-amber-200 border-amber-400/55 shadow-[0_0_16px_rgba(245,158,11,0.28)]',
    chipActiveClass:
      'bg-amber-500/20 text-amber-200 border-amber-400/60 shadow-[0_0_12px_rgba(245,158,11,0.25)]',
  },
  'crimson-pulse': {
    id: 'crimson-pulse',
    isLight: false,
    swatchPrimary: '#fb7185',
    swatchSecondary: '#a78bfa',
    swatchBg: '#13060c',
    accentHex: '#fb7185',
    secondaryHex: '#c084fc',
    canvasBgHex: '#12070d',
    canvasGridHex: 'rgba(244, 63, 94, 0.09)',
    canvasMajorGridHex: 'rgba(167, 139, 250, 0.15)',
    roomFillHex: 'rgba(34, 12, 24, 0.44)',
    roomFillSelectedHex: 'rgba(136, 19, 55, 0.50)',
    threeBgHex: '#12070d',
    threeFogHex: '#12070d',
    threeGridPrimaryHex: '#fb7185',
    threeGridSecondaryHex: '#351526',
    accentTextClass: 'text-rose-300',
    accentBorderClass: 'border-rose-400/50',
    accentSoftBgClass: 'bg-rose-500/15',
    primaryBtnClass:
      'bg-rose-400 text-slate-950 hover:bg-rose-300 shadow-[0_0_20px_rgba(251,113,133,0.45)]',
    navActiveClass:
      'bg-rose-500/15 text-rose-200 border-rose-400/55 shadow-[0_0_16px_rgba(251,113,133,0.28)]',
    chipActiveClass:
      'bg-rose-500/20 text-rose-200 border-rose-400/60 shadow-[0_0_12px_rgba(251,113,133,0.25)]',
  },
  'arctic-cobalt': {
    id: 'arctic-cobalt',
    isLight: false,
    swatchPrimary: '#60a5fa',
    swatchSecondary: '#38bdf8',
    swatchBg: '#060c18',
    accentHex: '#60a5fa',
    secondaryHex: '#38bdf8',
    canvasBgHex: '#060c18',
    canvasGridHex: 'rgba(96, 165, 250, 0.10)',
    canvasMajorGridHex: 'rgba(56, 189, 248, 0.16)',
    roomFillHex: 'rgba(15, 27, 50, 0.44)',
    roomFillSelectedHex: 'rgba(30, 58, 138, 0.50)',
    threeBgHex: '#060c18',
    threeFogHex: '#060c18',
    threeGridPrimaryHex: '#60a5fa',
    threeGridSecondaryHex: '#17284a',
    accentTextClass: 'text-blue-300',
    accentBorderClass: 'border-blue-400/50',
    accentSoftBgClass: 'bg-blue-500/15',
    primaryBtnClass:
      'bg-blue-400 text-slate-950 hover:bg-blue-300 shadow-[0_0_20px_rgba(96,165,250,0.45)]',
    navActiveClass:
      'bg-blue-500/15 text-blue-200 border-blue-400/55 shadow-[0_0_16px_rgba(96,165,250,0.28)]',
    chipActiveClass:
      'bg-blue-500/20 text-blue-200 border-blue-400/60 shadow-[0_0_12px_rgba(96,165,250,0.25)]',
  },
  'ivory-daylight': {
    id: 'ivory-daylight',
    isLight: true,
    swatchPrimary: '#0284c7',
    swatchSecondary: '#0f766e',
    swatchBg: '#eef3f9',
    accentHex: '#0284c7',
    secondaryHex: '#0d9488',
    canvasBgHex: '#f1f5f9',
    canvasGridHex: 'rgba(15, 23, 42, 0.07)',
    canvasMajorGridHex: 'rgba(2, 132, 199, 0.16)',
    roomFillHex: 'rgba(255, 255, 255, 0.48)',
    roomFillSelectedHex: 'rgba(224, 242, 254, 0.58)',
    threeBgHex: '#e2e8f0',
    threeFogHex: '#e2e8f0',
    threeGridPrimaryHex: '#0284c7',
    threeGridSecondaryHex: '#94a3b8',
    accentTextClass: 'text-sky-700',
    accentBorderClass: 'border-sky-600/45',
    accentSoftBgClass: 'bg-sky-500/12',
    primaryBtnClass:
      'bg-sky-600 text-white hover:bg-sky-500 shadow-[0_6px_18px_rgba(2,132,199,0.28)]',
    navActiveClass:
      'bg-sky-600/15 text-sky-800 border-sky-500/55 shadow-[0_2px_10px_rgba(2,132,199,0.16)]',
    chipActiveClass:
      'bg-sky-600/15 text-sky-800 border-sky-500/55 shadow-[0_2px_8px_rgba(2,132,199,0.16)]',
  },
};

export const THEME_IDS: ThemeId[] = [
  'cyber-neon',
  'emerald-net',
  'amber-forge',
  'crimson-pulse',
  'arctic-cobalt',
  'ivory-daylight',
];

export const BACKGROUND_IDS: BackgroundId[] = [
  'lava-lamp',
  'cyber-net',
  'aurora-waves',
  'starfield-warp',
  'clean-obsidian',
];

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && val in THEME_CONFIGS;
}

export function isValidBackgroundId(val: unknown): val is BackgroundId {
  return typeof val === 'string' && BACKGROUND_IDS.includes(val as BackgroundId);
}

export function isValidGlassLevel(val: unknown): val is GlassLevel {
  return val === 'subtle' || val === 'frosted' || val === 'crisp';
}

export function loadStoredPreferences(): StudioPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
    return {
      theme: isValidThemeId(parsed.theme) ? parsed.theme : DEFAULT_PREFERENCES.theme,
      background: isValidBackgroundId(parsed.background)
        ? parsed.background
        : DEFAULT_PREFERENCES.background,
      language:
        typeof parsed.language === 'string' &&
        ['en', 'tr', 'pl', 'ru', 'zh', 'es', 'hi', 'ar', 'fr', 'pt', 'ja', 'de'].includes(
          parsed.language
        )
          ? (parsed.language as LanguageCode)
          : DEFAULT_PREFERENCES.language,
      glassLevel: isValidGlassLevel(parsed.glassLevel)
        ? parsed.glassLevel
        : DEFAULT_PREFERENCES.glassLevel,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean'
          ? parsed.reducedMotion
          : DEFAULT_PREFERENCES.reducedMotion,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveStoredPreferences(prefs: StudioPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}
