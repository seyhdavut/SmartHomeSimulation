import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Cpu,
  Globe,
  Loader2,
  Monitor,
  Palette,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { checkBackendHealth, errorMessage, type RenderMode, type StudioApi } from '../api/client';
import { testAssistantConnection } from '../api/assistantClient';
import { ASSISTANT_MODELS, DEFAULT_ASSISTANT_MODEL } from '../assistant/models';
import { usePreferences } from '../context/PreferencesContext';
import { formatMessage, LANGUAGE_LIST } from '../i18n';
import {
  BACKGROUND_IDS,
  GlassLevel,
  THEME_CONFIGS,
  THEME_IDS,
} from '../theme/themeConfig';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'appearance' | 'language' | 'rendering';
  selectedModel?: string;
  allowedModels?: string[];
  onSelectModel?: (model: string) => void;
  api?: StudioApi | null;
  backendUrl?: string;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'appearance',
  selectedModel = DEFAULT_ASSISTANT_MODEL,
  allowedModels = ASSISTANT_MODELS,
  onSelectModel,
  api = null,
  backendUrl,
}) => {
  const {
    prefs,
    t,
    themeSpec,
    setTheme,
    setBackground,
    setLanguage,
    setGlassLevel,
    setReducedMotion,
    resetPreferences,
  } = usePreferences();

  const [activeTab, setActiveTab] = useState<'appearance' | 'language' | 'rendering'>(initialTab);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [renderMode, setRenderModeState] = useState<RenderMode | null>(null);
  const [vulkanAvailable, setVulkanAvailable] = useState(false);
  const [renderModeError, setRenderModeError] = useState('');
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setTestResult(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || !api) return;
    void api.renderMode().then((res) => setRenderModeState(res.mode)).catch(() => {});
    void api.vulkan().then((status) => setVulkanAvailable(status !== null)).catch(() => setVulkanAvailable(false));
  }, [isOpen, api]);

  const handleSelectRenderMode = async (mode: RenderMode) => {
    if (!api || restarting || mode === renderMode) return;
    setRenderModeError('');
    try {
      await api.setRenderMode(mode);
      setRenderModeState(mode);
      setRestarting(true);
      const url = backendUrl ?? window.location.origin;
      const poll = async () => {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        for (let attempt = 0; attempt < 40; attempt += 1) {
          const health = await checkBackendHealth(url);
          if (health.connected) { window.location.reload(); return; }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        window.location.reload();
      };
      void poll();
    } catch (err) {
      setRenderModeError(errorMessage(err));
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await testAssistantConnection(selectedModel, prefs.language);
      setTestResult({
        ok: true,
        text: formatMessage(t.settings.testConnectionOk, {
          model: res.model,
          ms: res.latencyMs,
        }),
      });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingConn(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const glassLevels: GlassLevel[] = ['subtle', 'frosted', 'crisp'];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/20 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      data-testid="settings-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="studio-glass-panel border rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="settings-modal-title" className="text-base font-semibold truncate">
              {t.settings.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 truncate">
              {t.settings.subtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="settings-reset-btn"
              onClick={resetPreferences}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.settings.resetDefaults}</span>
            </button>
            <button
              type="button"
              data-testid="settings-close-btn"
              onClick={onClose}
              aria-label={t.settings.close}
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200/80 dark:border-white/10 flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="settings-tab-appearance"
            onClick={() => setActiveTab('appearance')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'appearance'
                ? `${themeSpec.accentTextClass} border-current`
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>{t.settings.tabs.appearance}</span>
          </button>

          <button
            type="button"
            data-testid="settings-tab-language"
            onClick={() => setActiveTab('language')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'language'
                ? `${themeSpec.accentTextClass} border-current`
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{t.settings.tabs.language}</span>
          </button>

          <button
            type="button"
            data-testid="settings-tab-rendering"
            onClick={() => setActiveTab('rendering')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'rendering'
                ? `${themeSpec.accentTextClass} border-current`
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>{t.settings.tabs.rendering}</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 min-h-0">
          {activeTab === 'appearance' && (
            <>
              {/* Themes */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {t.settings.themeSectionTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {t.settings.themeSectionDesc}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {THEME_IDS.map((id) => {
                    const spec = THEME_CONFIGS[id];
                    const copy = t.settings.themes[id];
                    const isSelected = prefs.theme === id;

                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`theme-option-${id}`}
                        onClick={() => setTheme(id)}
                        className={`text-left p-3.5 rounded-xl border transition-all flex flex-col gap-2 ${
                          isSelected
                            ? `${themeSpec.chipActiveClass}`
                            : 'studio-glass-card border-slate-300/70 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                              style={{ backgroundColor: spec.swatchBg }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                              style={{ backgroundColor: spec.swatchPrimary }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                              style={{ backgroundColor: spec.swatchSecondary }}
                            />
                          </div>
                          {isSelected && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/15 dark:bg-white/10">
                              <Check className="w-3 h-3" />
                              {t.settings.activeLabel}
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="text-xs font-semibold">{copy.name}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                            {copy.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Live Backgrounds */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {t.settings.backgroundSectionTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {t.settings.backgroundSectionDesc}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {BACKGROUND_IDS.map((bgId) => {
                    const copy = t.settings.backgrounds[bgId];
                    const isSelected = prefs.background === bgId;

                    return (
                      <button
                        key={bgId}
                        type="button"
                        data-testid={`bg-option-${bgId}`}
                        onClick={() => setBackground(bgId)}
                        className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                          isSelected
                            ? `${themeSpec.chipActiveClass}`
                            : 'studio-glass-card border-slate-300/70 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Sparkles className={`w-4 h-4 ${isSelected ? themeSpec.accentTextClass : 'text-slate-500'}`} />
                          {isSelected && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/15 dark:bg-white/10">
                              <Check className="w-3 h-3" />
                              {t.settings.activeLabel}
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="text-xs font-semibold">{copy.name}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                            {copy.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Glass Blur & Motion */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {t.settings.effectsSectionTitle}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="studio-glass-card border rounded-xl p-3.5 space-y-2.5">
                    <div className="text-xs font-medium">{t.settings.glassLabel}</div>
                    <div className="grid grid-cols-3 gap-2">
                      {glassLevels.map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          data-testid={`glass-option-${lvl}`}
                          onClick={() => setGlassLevel(lvl)}
                          className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-colors ${
                            prefs.glassLevel === lvl
                              ? themeSpec.chipActiveClass
                              : 'border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5'
                          }`}
                        >
                          {t.settings.glassOptions[lvl]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="studio-glass-card border rounded-xl p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium">{t.settings.reducedMotionLabel}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {t.settings.reducedMotionDesc}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.reducedMotion}
                      data-testid="reduced-motion-toggle"
                      onClick={() => setReducedMotion(!prefs.reducedMotion)}
                      className={`w-11 h-6 rounded-full border transition-colors relative shrink-0 ${
                        prefs.reducedMotion
                          ? `${themeSpec.primaryBtnClass} border-transparent`
                          : 'bg-slate-300 dark:bg-slate-800 border-slate-400 dark:border-slate-600'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                          prefs.reducedMotion ? 'translate-x-5.5 rtl:-translate-x-5.5' : 'translate-x-1 rtl:-translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </section>

              {/* Gemini Assistant Model Selection & Connection Test */}
              {onSelectModel && (
                <section className="space-y-3" data-testid="settings-ai-model-section">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        {t.settings.aiModelSectionTitle}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {t.settings.aiModelSectionDesc}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="settings-test-gemini-btn"
                      disabled={testingConn}
                      onClick={() => void handleTestConnection()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-60 ${themeSpec.chipActiveClass}`}
                    >
                      {testingConn ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Activity className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {testingConn
                          ? t.settings.testingConnection
                          : t.settings.testConnectionBtn}
                      </span>
                    </button>
                  </div>

                  {testResult && (
                    <div
                      data-testid="settings-test-gemini-result"
                      className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                        testResult.ok
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {testResult.text}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {allowedModels.map((modelId) => {
                      const isSelected = selectedModel === modelId;
                      const meta =
                        t.settings.aiModels[
                          modelId as keyof typeof t.settings.aiModels
                        ] ?? {
                          name: modelId,
                          desc: modelId,
                        };

                      return (
                        <button
                          key={modelId}
                          type="button"
                          data-testid={`ai-model-option-${modelId}`}
                          onClick={() => onSelectModel(modelId)}
                          className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                            isSelected
                              ? `${themeSpec.chipActiveClass}`
                              : 'studio-glass-card border-slate-300/70 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Cpu
                              className={`w-4 h-4 ${isSelected ? themeSpec.accentTextClass : 'text-slate-500'}`}
                            />
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/15 dark:bg-white/10">
                                <Check className="w-3 h-3" />
                                {t.settings.activeLabel}
                              </span>
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-semibold">{meta.name}</div>
                            <div className="text-[11px] font-mono opacity-75 mt-0.5">
                              {modelId}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                              {meta.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
          {activeTab === 'language' && (
            <section className="space-y-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {t.settings.languageSectionTitle}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {t.settings.languageSectionDesc}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {LANGUAGE_LIST.map((lang) => {
                  const isSelected = prefs.language === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      data-testid={`lang-option-${lang.code}`}
                      onClick={() => setLanguage(lang.code)}
                      className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                        isSelected
                          ? themeSpec.chipActiveClass
                          : 'studio-glass-card border-slate-300/70 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{lang.nativeName}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                          <span>{lang.englishName}</span>
                          <span className="font-mono uppercase text-[10px] opacity-75">
                            {lang.code}
                          </span>
                          {lang.dir === 'rtl' && (
                            <span className="text-[10px] font-mono px-1 rounded bg-slate-500/15">
                              RTL
                            </span>
                          )}
                        </div>
                      </div>
                      {isSelected && <Check className={`w-4 h-4 shrink-0 ${themeSpec.accentTextClass}`} />}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {activeTab === 'rendering' && (
            <section className="space-y-3" data-testid="settings-rendering-section">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {t.settings.rendering.sectionTitle}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {t.settings.rendering.sectionDesc}
                </p>
              </div>

              {renderModeError && (
                <div className="rounded-xl border px-3.5 py-2 text-xs font-medium border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300">
                  {renderModeError}
                </div>
              )}

              {restarting && (
                <div
                  data-testid="render-mode-restarting"
                  className="rounded-xl border px-3.5 py-2 text-xs font-medium flex items-center gap-2 border-sky-500/40 bg-sky-500/12 text-sky-700 dark:text-sky-300"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t.settings.rendering.restarting}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(['three_js', 'vulkan'] as const).map((mode) => {
                  const isSelected = renderMode === mode;
                  const disabled = !api || restarting || (mode === 'vulkan' && !vulkanAvailable);
                  const copy = mode === 'three_js' ? t.settings.rendering.threeJs : t.settings.rendering.vulkan;
                  return (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`render-mode-option-${mode}`}
                      disabled={disabled}
                      onClick={() => void handleSelectRenderMode(mode)}
                      className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                        isSelected
                          ? themeSpec.chipActiveClass
                          : 'studio-glass-card border-slate-300/70 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Monitor className={`w-4 h-4 ${isSelected ? themeSpec.accentTextClass : 'text-slate-500'}`} />
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-black/15 dark:bg-white/10">
                            <Check className="w-3 h-3" />
                            {t.settings.activeLabel}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="text-xs font-semibold">{copy.name}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                          {copy.desc}
                        </div>
                        {mode === 'vulkan' && !vulkanAvailable && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 leading-snug">
                            {t.settings.rendering.vulkanUnavailable}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
