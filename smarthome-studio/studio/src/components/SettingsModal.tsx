import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { errorMessage, StudioApiError, vulkanUnavailableMessage, type RenderMode, type StudioApi } from '../api/client';
import { usePreferences } from '../context/PreferencesContext';
import { LANGUAGE_LIST, type LanguageCode } from '../i18n';
import { THEME_CONFIGS, THEME_IDS } from '../theme/themeConfig';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  api?: StudioApi | null;
}

/** Only the three choices a user needs: language, theme and 3D engine. */
export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, api = null }) => {
  const { prefs, t, themeSpec, setTheme, setLanguage } = usePreferences();
  const [renderMode, setRenderMode] = useState<{ mode: RenderMode; selected: RenderMode } | null>(null);
  const [vulkanAvailable, setVulkanAvailable] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !api) return;
    setError('');
    void api.renderMode().then(setRenderMode).catch(() => {});
    void api.vulkan().then(status => setVulkanAvailable(status !== null)).catch(() => setVulkanAvailable(false));
  }, [isOpen, api]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectRenderMode = async (mode: RenderMode) => {
    if (!api || mode === renderMode?.selected) return;
    setError('');
    try {
      setRenderMode(await api.setRenderMode(mode));
    } catch (failure) {
      setError(failure instanceof StudioApiError && failure.status === 409
        ? vulkanUnavailableMessage(prefs.language === 'tr') : errorMessage(failure));
    }
  };

  const engineName = (mode: RenderMode) => mode === 'vulkan' ? t.settings.rendering.vulkan.name : t.settings.rendering.threeJs.name;
  const heading = 'text-sm font-semibold';
  const choice = (selected: boolean) => `rounded-lg border px-3 py-2 text-sm text-left transition-colors disabled:opacity-50 ${
    selected ? themeSpec.chipActiveClass : 'studio-glass-card border-slate-300/70 dark:border-white/10'
  }`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      data-testid="settings-modal"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="border rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-white/15 text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between gap-4">
          <h2 id="settings-modal-title" className="text-lg font-semibold">{t.toolbar.settings}</h2>
          <button type="button" data-testid="settings-close-btn" onClick={onClose} aria-label={t.settings.close} className="p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block space-y-2">
          <span className={heading}>{t.settings.tabs.language}</span>
          <select data-testid="lang-select" value={prefs.language}
            onChange={event => setLanguage(event.target.value as LanguageCode)}
            className="w-full rounded-lg border border-slate-300 dark:border-white/20 bg-white dark:bg-slate-900 px-3 py-2 text-sm">
            {LANGUAGE_LIST.map(language => <option key={language.code} value={language.code}>{language.nativeName}</option>)}
          </select>
        </label>

        <section className="space-y-2">
          <h3 className={heading}>{t.settings.themeSectionTitle}</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {THEME_IDS.map(id => (
              <button key={id} type="button" data-testid={`theme-option-${id}`} aria-pressed={prefs.theme === id}
                onClick={() => setTheme(id)} className={choice(prefs.theme === id) + ' flex items-center gap-2'}>
                <span className="w-4 h-4 rounded-full border border-white/25 shrink-0" style={{ backgroundColor: THEME_CONFIGS[id].swatchPrimary }} />
                <span>{t.settings.themes[id].name}</span>
              </button>
            ))}
          </div>
        </section>

        {api && (
          <section className="space-y-2" data-testid="settings-rendering-section">
            <h3 className={heading}>{t.settings.rendering.sectionTitle}</h3>
            <p className="text-xs opacity-70">{t.settings.rendering.sectionDesc}</p>
            <div className="grid grid-cols-2 gap-2">
              {(['three_js', 'vulkan'] as const).map(mode => (
                <button key={mode} type="button" data-testid={`render-mode-option-${mode}`} aria-pressed={renderMode?.selected === mode}
                  disabled={mode === 'vulkan' && !vulkanAvailable} onClick={() => void selectRenderMode(mode)}
                  className={choice(renderMode?.selected === mode)}>
                  {mode === 'three_js' ? t.settings.rendering.threeJs.name : t.settings.rendering.vulkan.name}
                </button>
              ))}
            </div>
            {renderMode && (
              <p data-testid="render-mode-state" role="status" className={'text-xs ' + (renderMode.selected !== renderMode.mode
                ? 'font-semibold text-amber-600 dark:text-amber-400' : 'opacity-70')}>
                {(prefs.language === 'tr' ? 'Şu an çalışan motor: ' : 'Running now: ') + engineName(renderMode.mode)}
                {renderMode.selected !== renderMode.mode && (prefs.language === 'tr'
                  ? '. ' + engineName(renderMode.selected) + ' seçimi kaydedildi; uygulamayı kapatıp yeniden başlatınca geçerli olur.'
                  : '. ' + engineName(renderMode.selected) + ' is saved and takes effect after you restart the application.')}
              </p>
            )}
            {!vulkanAvailable && <p className="text-xs text-amber-600 dark:text-amber-400">{t.settings.rendering.vulkanUnavailable}</p>}
            {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-300">{error}</p>}
          </section>
        )}
      </div>
    </div>
  );
};
