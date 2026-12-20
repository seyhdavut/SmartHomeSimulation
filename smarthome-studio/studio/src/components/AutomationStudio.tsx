import React, { useState } from 'react';
import { Play, Plus, CheckCircle2, AlertCircle, Clock, Download } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { clampPluginParam } from '../engine/validation';
import { formatMessage } from '../i18n';
import { ExecutionTraceEntry, JavaPlugin } from '../types/studio';
import { createControllerDraft } from '../data/controllerDraft';

interface AutomationStudioProps {
  plugins: JavaPlugin[];
  traces: ExecutionTraceEntry[];
  onUpdatePlugin: (pluginId: string, patch: Partial<JavaPlugin>) => void;
  onAddPlugin: (plugin: JavaPlugin) => void;
  onCompilePlugin: (pluginId: string) => Promise<void>;
}

export const AutomationStudio: React.FC<AutomationStudioProps> = ({
  plugins,
  traces,
  onUpdatePlugin,
  onAddPlugin,
  onCompilePlugin,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';
  const [selectedId, setSelectedId] = useState<string>(plugins[0]?.id ?? '');
  const [compiling, setCompiling] = useState(false);
  const [showNewForm, setShowNewForm] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassError, setNewClassError] = useState<string | null>(null);

  const activePlugin = plugins.find((p) => p.id === selectedId) || plugins[0];

  const handleCompile = async () => {
    if (!activePlugin) return;
    setCompiling(true);
    try { await onCompilePlugin(activePlugin.id); }
    finally { setCompiling(false); }
  };

  const downloadSource = () => {
    if (!activePlugin) return;
    const url = URL.createObjectURL(new Blob([activePlugin.sourceCode], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = activePlugin.fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleParamChange = (paramKey: string, rawVal: number) => {
    if (!activePlugin) return;
    const nextParams = activePlugin.params.map((p) =>
      p.key === paramKey ? { ...p, value: clampPluginParam(p, rawVal) } : p
    );
    onUpdatePlugin(activePlugin.id, { params: nextParams });
  };

  const handleCreatePlugin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newClassName.trim().replace(/[^a-zA-Z0-9]/g, '');
    if (!cleaned || !/^[A-Z][a-zA-Z0-9]{2,}$/.test(cleaned)) {
      setNewClassError(t.automation.classErrorPrefix);
      return;
    }
    if (plugins.some((p) => p.className === cleaned)) {
      setNewClassError(t.automation.classExistsError);
      return;
    }
    const created = createControllerDraft(cleaned);
    onAddPlugin(created);
    setSelectedId(created.id);
    setNewClassName('');
    setNewClassError(null);
    setShowNewForm(false);
  };

  const lineCount = activePlugin ? activePlugin.sourceCode.split('\n').length : 1;

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-transparent text-slate-900 dark:text-slate-100">
      {/* Left Plugin Tree */}
      <aside className="studio-glass-panel w-full lg:w-64 border-b lg:border-b-0 lg:border-r p-4 flex flex-col gap-4 overflow-y-auto shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            {tr ? 'Java taslakları' : 'Java source drafts'}
          </h2>
          <button
            type="button"
            onClick={() => setShowNewForm((prev) => !prev)}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors ${themeSpec.accentTextClass} hover:bg-slate-200/60 dark:hover:bg-white/10`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.automation.newBtn}</span>
          </button>
        </div>

        {showNewForm && (
          <form onSubmit={handleCreatePlugin} className="studio-glass-card p-3 border rounded-lg space-y-2.5">
            <label htmlFor="new-plugin-class" className="block text-xs font-medium">
              {t.automation.classNameLabel}
            </label>
            <input
              id="new-plugin-class"
              type="text"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="AdaptiveShadeRule"
              className="w-full px-2.5 py-1.5 bg-white dark:bg-[#131A26] border border-slate-300 dark:border-slate-700 rounded text-xs font-mono focus:outline-none focus:border-sky-500"
            />
            {newClassError && (
              <p className="text-[11px] text-rose-500 dark:text-rose-400" role="alert">
                {newClassError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowNewForm(false);
                  setNewClassError(null);
                }}
                className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400"
              >
                {t.automation.cancel}
              </button>
              <button
                type="submit"
                className={`px-3 py-1 text-xs font-semibold rounded ${themeSpec.primaryBtnClass}`}
              >
                {t.automation.create}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-1.5">
          {plugins.map((plugin) => {
            const isSel = plugin.id === activePlugin?.id;
            const desc = t.automation.pluginDescriptions[plugin.id] ?? plugin.description;
            return (
              <div
                key={plugin.id}
                className={`rounded-lg border p-2.5 transition-colors ${
                  isSel ? themeSpec.chipActiveClass : 'studio-glass-card hover:brightness-110'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedId(plugin.id)}
                    className="text-left text-xs font-mono font-medium truncate flex-1"
                  >
                    {plugin.fileName}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePlugin(plugin.id, { enabled: !plugin.enabled })}
                    aria-label={plugin.className}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors shrink-0 border ${
                      plugin.enabled
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {plugin.enabled ? t.automation.active : t.automation.off}
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                  {desc}
                </p>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Center Code Editor */}
      <div className="flex-1 flex flex-col min-w-0 bg-transparent">
        {activePlugin && (
          <>
            <div className="studio-glass-panel px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <div className={`text-xs font-mono ${themeSpec.accentTextClass}`}>
                  {activePlugin.packageName}.{activePlugin.className}
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-[11px]">
                  {activePlugin.compileStatus === 'compiled' && (
                    <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{activePlugin.compileMessage}</span>
                    </span>
                  )}
                  {activePlugin.compileStatus === 'dirty' && (
                    <span className="flex items-center gap-1 text-amber-600 dark:text-amber-300">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{t.automation.modifiedNote}</span>
                    </span>
                  )}
                  {activePlugin.compileStatus === 'error' && (
                    <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{activePlugin.compileMessage}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className="flex items-center gap-2 rounded border px-3 py-1.5 text-xs"
                  onClick={downloadSource}>
                  <Download className="w-3.5 h-3.5" /> .java
                </button>
                <button type="button" onClick={handleCompile} disabled={compiling}
                  className={`flex items-center gap-2 px-3.5 py-1.5 disabled:opacity-60 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${themeSpec.primaryBtnClass}`}>
                  <Play className="w-3.5 h-3.5" />
                  <span>{compiling ? (tr ? 'Denetleniyor…' : 'Checking…') : (tr ? 'Taslağı denetle' : 'Check draft')}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 flex min-h-[280px] overflow-auto studio-glass-panel" dir="ltr">
              <div
                aria-hidden="true"
                className="py-4 px-3 select-none text-right font-mono text-xs leading-6 text-slate-500 border-r border-slate-300/60 dark:border-white/10 shrink-0"
              >
                {Array.from({ length: lineCount }).map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <label htmlFor="java-source-editor" className="sr-only">
                {activePlugin.fileName}
              </label>
              <textarea
                id="java-source-editor"
                spellCheck={false}
                value={activePlugin.sourceCode}
                onChange={(e) =>
                  onUpdatePlugin(activePlugin.id, {
                    sourceCode: e.target.value,
                    compileStatus: 'dirty',
                  })
                }
                className="flex-1 p-4 bg-transparent font-mono text-xs leading-6 text-slate-900 dark:text-slate-100 resize-none focus:outline-none min-w-[420px]"
              />
            </div>
          </>
        )}
      </div>

      {/* Right Parameter Tuning & Execution Trace */}
      <aside className="studio-glass-panel w-full lg:w-80 border-t lg:border-t-0 lg:border-l p-4 flex flex-col gap-5 overflow-y-auto shrink-0">
        {activePlugin && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-3">
              {t.automation.paramTuning}
            </h3>
            <div className="space-y-4">
              {activePlugin.params.map((param) => (
                <div key={param.key}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor={`param-${param.key}`} className="text-slate-700 dark:text-slate-300">
                      {t.automation.paramLabels[param.key] ?? param.label}
                    </label>
                    <span className={`font-mono tabular-nums font-medium ${themeSpec.accentTextClass}`}>
                      {param.value}
                      {param.unit ? ` ${param.unit}` : ''}
                    </span>
                  </div>
                  <input
                    id={`param-${param.key}`}
                    type="range"
                    min={param.min}
                    max={param.max}
                    step={param.step}
                    value={param.value}
                    onChange={(e) => handleParamChange(param.key, Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-slate-300/70 dark:border-white/10 flex-1 flex flex-col min-h-[200px]">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              {t.automation.traceDebugger}
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {formatMessage(t.automation.eventsCount, { count: traces.length })}
            </span>
          </div>

          <div className="studio-glass-card flex-1 border rounded-lg p-2.5 overflow-y-auto space-y-2 max-h-80 lg:max-h-none">
            {traces.length === 0 ? (
              <p className="text-xs text-slate-500 p-2">{t.automation.traceEmpty}</p>
            ) : (
              traces.slice(0, 25).map((tr) => (
                <div
                  key={tr.id}
                  className="text-[11px] border-b border-slate-200 dark:border-slate-800/70 pb-1.5 last:border-b-0"
                >
                  <div className="flex items-center justify-between font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span>
                      {tr.simTimeLabel} · {tr.pluginClass}
                    </span>
                    <span>{tr.execTimeUs} µs</span>
                  </div>
                  <div
                    className={`mt-0.5 ${
                      tr.severity === 'fault'
                        ? 'text-rose-600 dark:text-rose-300'
                        : tr.severity === 'warn'
                          ? 'text-amber-600 dark:text-amber-300'
                          : ''
                    }`}
                  >
                    [{tr.roomName}] {tr.action}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
