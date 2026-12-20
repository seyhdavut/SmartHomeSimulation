import React from 'react';
import { Bot, StepForward, RotateCcw, Server, LogOut, SlidersHorizontal } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { BackendConnectionState, UserSession } from '../types/studio';
import { formatSimTime } from '../engine/validation';

interface StudioToolbarProps {
  projectName: string;
  simTimeSec: number;
  tickCount: number;
  speedMultiplier: number;
  onChangeSpeed: (speed: number) => void;
  onStepOnce: () => void;
  stepDisabled: boolean;
  onResetSimulation: () => void;
  connection: BackendConnectionState;
  onOpenBackendSettings: () => void;
  onOpenSettings: () => void;
  assistantOpen: boolean;
  onToggleAssistant: () => void;
  session: UserSession;
  onSignOut: () => void;
  onOpenPipeline: () => void;
  onOpenExperiments: () => void;
  onOpenAccount: () => void;
}

export const StudioToolbar: React.FC<StudioToolbarProps> = ({
  projectName,
  simTimeSec,
  tickCount,
  speedMultiplier,
  onChangeSpeed,
  onStepOnce,
  stepDisabled,
  onResetSimulation,
  connection,
  onOpenBackendSettings,
  onOpenSettings,
  assistantOpen,
  onToggleAssistant,
  session,
  onSignOut,
  onOpenPipeline,
  onOpenExperiments,
  onOpenAccount,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';

  return (
    <div className="studio-glass-panel h-11 px-6 border-b flex items-center justify-between gap-4 text-xs shrink-0 overflow-x-auto text-slate-800 dark:text-slate-100">
      <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
        <span className="font-medium">{projectName}</span>
        <span className="opacity-40" aria-hidden="true">
          /
        </span>
        <span className={`font-mono tabular-nums ${themeSpec.accentTextClass}`} data-testid="sim-clock">
          {t.toolbar.simTime} {formatSimTime(simTimeSec)}
        </span>
        <span className="opacity-40" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-fuchsia-600 dark:text-fuchsia-300" data-testid="sim-tick">
          {t.toolbar.tick} {tickCount}
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {/* Step & Speed controls */}
        <div className="studio-glass-card flex items-center gap-1 p-0.5 border rounded-md">
          {[1, 5, 20].map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => onChangeSpeed(spd)}
              className={`px-2 py-1 rounded text-xs font-mono tabular-nums transition-colors ${
                speedMultiplier === spd
                  ? `${themeSpec.chipActiveClass} border`
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border border-transparent'
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onStepOnce}
          disabled={stepDisabled}
          className="studio-glass-card flex items-center gap-1.5 px-2.5 py-1 border rounded-md hover:brightness-110 transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
          title={t.toolbar.stepTitle}
        >
          <StepForward className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
          <span>{t.toolbar.step}</span>
        </button>

        <button
          type="button"
          onClick={onResetSimulation}
          className="studio-glass-card flex items-center gap-1.5 px-2.5 py-1 border rounded-md hover:brightness-110 transition-all whitespace-nowrap shrink-0"
          title={t.toolbar.resetTitle}
        >
          <RotateCcw className="w-3.5 h-3.5 text-fuchsia-500 dark:text-fuchsia-300" />
          <span>{t.toolbar.reset}</span>
        </button>

        <span className="h-4 w-px bg-slate-300 dark:bg-white/15 shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenBackendSettings}
          className="studio-glass-card flex items-center gap-1.5 px-2.5 py-1 border rounded-md hover:brightness-110 transition-all whitespace-nowrap shrink-0"
        >
          <Server className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
          <span>{connection.connected ? t.toolbar.javaConnected : (tr ? 'Java çevrimdışı' : 'Java offline')}</span>
        </button>

        <button type="button" className="studio-glass-card rounded-md border px-2.5 py-1" onClick={onOpenPipeline}>Pipeline</button>
        <button type="button" className="studio-glass-card rounded-md border px-2.5 py-1" onClick={onOpenExperiments}>
          {tr ? 'Deneyler' : 'Experiments'}
        </button>
        <button type="button" className="studio-glass-card rounded-md border px-2.5 py-1" onClick={onOpenAccount}>
          {tr ? 'Hesap' : 'Account'}
        </button>

        <button
          type="button"
          onClick={onToggleAssistant}
          aria-expanded={assistantOpen}
          data-testid="toggle-assistant-btn"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            assistantOpen
              ? themeSpec.chipActiveClass
              : 'studio-glass-card hover:brightness-110'
          }`}
        >
          <Bot className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
          <span>{t.toolbar.aiAssistant}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          data-testid="open-settings-btn"
          className="studio-glass-card flex items-center gap-1.5 px-2.5 py-1 border rounded-md hover:brightness-110 transition-all whitespace-nowrap shrink-0"
          title={t.toolbar.settings}
        >
          <SlidersHorizontal className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
          <span>{t.toolbar.settings}</span>
        </button>

        <span className="text-slate-600 dark:text-slate-300 hidden xl:inline whitespace-nowrap shrink-0">
          {session.name}
        </span>

        <button
          type="button"
          onClick={onSignOut}
          aria-label={t.toolbar.signOut}
          className="flex items-center gap-1 px-2 py-1 text-slate-600 dark:text-slate-400 hover:text-rose-500 dark:hover:text-fuchsia-300 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t.toolbar.signOut}</span>
        </button>
      </div>
    </div>
  );
};
