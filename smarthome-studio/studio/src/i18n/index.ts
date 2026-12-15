import { ar } from './locales/ar';
import { de } from './locales/de';
import { en } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { hi } from './locales/hi';
import { ja } from './locales/ja';
import { pl } from './locales/pl';
import { pt } from './locales/pt';
import { ru } from './locales/ru';
import { tr } from './locales/tr';
import { zh } from './locales/zh';
import { LANGUAGE_LIST, LanguageCode, LanguageOption, TranslationBundle } from './types';

export type { LanguageCode, LanguageOption, PreAnswerItem, TranslationBundle } from './types';
export { LANGUAGE_LIST } from './types';

export const TRANSLATIONS: Record<LanguageCode, TranslationBundle> = {
  en,
  tr,
  pl,
  ru,
  zh,
  es,
  hi,
  ar,
  fr,
  pt,
  ja,
  de,
};

export function isSupportedLanguage(value: unknown): value is LanguageCode {
  return typeof value === 'string' && value in TRANSLATIONS;
}

export function getTranslations(language: LanguageCode = 'en'): TranslationBundle {
  return TRANSLATIONS[language] ?? TRANSLATIONS.en;
}

export function getLanguageMeta(language: LanguageCode = 'en'): LanguageOption {
  return LANGUAGE_LIST.find((item) => item.code === language) ?? LANGUAGE_LIST[0];
}

export function formatMessage(
  template: string,
  vars?: Record<string, string | number>
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, key) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`
  );
}
