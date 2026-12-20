import React from 'react';
import { usePreferences } from '../context/PreferencesContext';
import { StudioModule } from '../types/studio';

interface TopBarProps {
  activeModule: StudioModule;
  onSelectModule: (mod: StudioModule) => void;
  isRunning: boolean;
  onToggleRun: () => void;
  runDisabled: boolean;
}

const MODULE_ORDER: StudioModule[] = [
  StudioModule.BLUEPRINT,
  StudioModule.DEVICES,
  StudioModule.AUTOMATION,
  StudioModule.PHYSICS,
  StudioModule.BENCHMARKS,
];

export const TopBar: React.FC<TopBarProps> = ({
  activeModule,
  onSelectModule,
  isRunning,
  onToggleRun,
  runDisabled,
}) => {
  const { t, themeSpec } = usePreferences();

  return (
    <header className="studio-glass-topbar h-14 px-6 border-b flex items-center justify-between gap-6 shrink-0 shadow-sm">
      {/* Zone 1: Single wordmark */}
      <span
        className={`text-base font-semibold tracking-tight whitespace-nowrap shrink-0 ${themeSpec.accentTextClass}`}
      >
        SmartHome SimStudio
      </span>

      {/* Zone 2: 5 concise single-line nav links */}
      <nav aria-label="Studio modules" className="flex items-center gap-5 overflow-x-auto">
        {MODULE_ORDER.map((id) => {
          const active = activeModule === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`nav-${id}`}
              onClick={() => onSelectModule(id)}
              aria-current={active ? 'page' : undefined}
              className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? `border-current ${themeSpec.accentTextClass}`
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
              }`}
            >
              {t.nav[id]}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: 1 primary CTA */}
      <div className="shrink-0">
        <button
          type="button"
          data-testid="toggle-run-btn"
          onClick={onToggleRun}
          disabled={runDisabled && !isRunning}
          className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
            isRunning
              ? 'bg-fuchsia-500 hover:bg-fuchsia-400 text-slate-950 shadow-[0_0_18px_rgba(232,121,249,0.45)]'
              : themeSpec.primaryBtnClass
          }`}
        >
          {isRunning ? t.nav.pauseSimulation : t.nav.runSimulation}
        </button>
      </div>
    </header>
  );
};
