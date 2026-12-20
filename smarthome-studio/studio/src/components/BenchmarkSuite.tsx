import React, { useEffect, useState } from 'react';
import { Play, Download } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { SEED_BENCHMARK_SCENARIOS } from '../data/seedProject';
import { formatMessage } from '../i18n';
import { errorMessage, type StudioApi } from '../api/client';
import type { AlgorithmOption } from '../domain/experiment';
import {
  BenchmarkResult,
  BenchmarkScenario,
  Room,
} from '../types/studio';

interface BenchmarkSuiteProps {
  rooms: Room[];
  api: StudioApi;
  readOnly: boolean;
  onRunBenchmark: (scenario: BenchmarkScenario, algorithmIds: string[], kind: 'controller' | 'route') => Promise<BenchmarkResult[]>;
}

export const BenchmarkSuite: React.FC<BenchmarkSuiteProps> = ({
  rooms,
  api,
  readOnly,
  onRunBenchmark,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';
  const [algorithms, setAlgorithms] = useState<AlgorithmOption[]>([]);
  const [kind, setKind] = useState<'controller' | 'route'>('controller');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    SEED_BENCHMARK_SCENARIOS[0].id
  );
  const [selectedAlgIds, setSelectedAlgIds] = useState<string[]>([
    'proportional',
    'hysteresis',
  ]);
  const [results, setResults] = useState<BenchmarkResult[]>([]);
  const [running, setRunning] = useState(false);
  const [validationNote, setValidationNote] = useState<string | null>(null);

  const seriesColors = [themeSpec.accentHex, themeSpec.secondaryHex, '#10b981', '#f59e0b'];

  const selectedScenario =
    SEED_BENCHMARK_SCENARIOS.find((s) => s.id === selectedScenarioId) ||
    SEED_BENCHMARK_SCENARIOS[0];

  const getScenarioCopy = (sc: BenchmarkScenario) => ({
    name: t.benchmarks.scenarios[sc.id]?.name ?? sc.name,
    desc: t.benchmarks.scenarios[sc.id]?.desc ?? sc.description,
  });

  const availableAlgorithms = algorithms.filter(algorithm => algorithm.kind === kind);
  const refreshAlgorithms = () => {
    void api.algorithms().then(setAlgorithms).catch(error => setValidationNote(errorMessage(error)));
  };

  const executeBenchmark = async () => {
    if (selectedAlgIds.length === 0) {
      setValidationNote(t.benchmarks.selectOneError);
      return;
    }
    setValidationNote(null);
    setRunning(true);
    try {
      const data = await onRunBenchmark(selectedScenario, selectedAlgIds, kind);
      setResults(data);
    } catch (error) { setValidationNote(errorMessage(error)); }
    finally { setRunning(false); }
  };

  useEffect(() => {
    let active = true;
    void api.algorithms().then(values => { if (active) setAlgorithms(values); })
      .catch(error => { if (active) setValidationNote(errorMessage(error)); });
    return () => { active = false; };
  }, [api]);

  const toggleAlgorithm = (id: string) => {
    setSelectedAlgIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    if (results.length === 0) return;
    const headers = [
      'Algorithm',
      'Scenario',
      'TotalEnergy_kWh',
      'ComfortViolation_DegHrs',
      'PeakDemand_kW',
      'AvgExecTime_us',
      'SettlingTime_min',
      'OscillationIndex',
    ];
    const scenarioName = getScenarioCopy(selectedScenario).name;
    const escapeCell = (value: string) => '"' + (/^[=+\-@]/.test(value) ? "'" + value : value).replaceAll('"', '""') + '"';
    const rows = results.map((r) => [
      escapeCell(r.algorithmName),
      escapeCell(scenarioName),
      r.totalEnergyKwh,
      r.comfortViolationDegHrs,
      r.peakDemandKw,
      r.avgExecTimeUs,
      r.settlingTimeMin,
      r.oscillationIndex,
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `benchmark-${selectedScenario.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const chartW = 960;
  const chartH = 210;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const minErr = -4;
  const maxErr = 4;
  const errToY = (err: number) =>
    padT + plotH - ((Math.max(minErr, Math.min(maxErr, err)) - minErr) / (maxErr - minErr)) * plotH;

  const selectedCopy = getScenarioCopy(selectedScenario);

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-transparent text-slate-900 dark:text-slate-100">
      {/* Left Benchmark Configurator */}
      <aside className="studio-glass-panel w-full lg:w-80 border-b lg:border-b-0 lg:border-r p-5 space-y-6 overflow-y-auto shrink-0">
        <div>
          <h2 className={`text-xs font-semibold uppercase tracking-wider mb-3 ${themeSpec.accentTextClass}`}>
            {t.benchmarks.scenarioHeading}
          </h2>
          <div className="space-y-2">
            {SEED_BENCHMARK_SCENARIOS.map((sc) => {
              const active = sc.id === selectedScenarioId;
              const scCopy = getScenarioCopy(sc);
              return (
                <button
                  key={sc.id}
                  type="button"
                  disabled={running}
                  onClick={() => { setSelectedScenarioId(sc.id); setResults([]); }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    active ? themeSpec.chipActiveClass : 'studio-glass-card hover:brightness-110'
                  }`}
                >
                  <div className="text-xs font-semibold">{scCopy.name}</div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {scCopy.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-300/70 dark:border-white/10">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-3">
            {t.benchmarks.algorithmsHeading}
          </h2>
          <label className="mb-2 block text-xs">
            {tr ? 'Karşılaştırma türü' : 'Comparison type'}
            <select className="mt-1 w-full rounded border bg-white p-1.5 dark:bg-slate-950"
              value={kind} disabled={running} onChange={event => {
                const next = event.target.value as 'controller' | 'route';
                setKind(next);
                setSelectedAlgIds(next === 'route' ? ['row-sweep', 'nearest-cell'] : ['proportional', 'hysteresis']);
                setResults([]);
                if (next === 'route') setSelectedScenarioId('sc-vacuum-room');
              }}>
              <option value="controller">{tr ? 'Oda kontrolü' : 'Room control'}</option>
              <option value="route">{tr ? 'Süpürge rotası' : 'Vacuum route'}</option>
            </select>
          </label>
          <div className="space-y-2 text-xs">
            {availableAlgorithms.map((alg) => (
              <label
                key={alg.id}
                className="studio-glass-card flex items-center gap-2.5 p-2 rounded-lg border cursor-pointer hover:brightness-110"
              >
                <input
                  type="checkbox"
                  checked={selectedAlgIds.includes(alg.id)}
                  disabled={running || (selectedAlgIds.length >= 4 && !selectedAlgIds.includes(alg.id))}
                  onChange={() => toggleAlgorithm(alg.id)}
                  className="rounded border-slate-400 dark:border-slate-700 accent-sky-500"
                />
                <span className="font-mono truncate">{alg.label}</span>
              </label>
            ))}
          </div>
          <button type="button" className="mt-2 rounded border px-2 py-1 text-xs" onClick={refreshAlgorithms}>
            {tr ? 'Algoritmaları yenile' : 'Refresh algorithms'}
          </button>
          {validationNote && (
            <p className="mt-2 text-xs text-rose-500 dark:text-rose-400" role="alert">
              {validationNote}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={executeBenchmark}
          disabled={running || readOnly || selectedAlgIds.length === 0}
          className={`w-full py-2.5 px-4 disabled:opacity-60 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 ${themeSpec.primaryBtnClass}`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? t.benchmarks.running : t.benchmarks.runBtn}</span>
        </button>
      </aside>

      {/* Right Comparison Stage */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="studio-glass-panel border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 shadow-lg">
            <div>
              <h1 className={`text-xl font-semibold ${themeSpec.accentTextClass}`}>
                {selectedCopy.name}
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {formatMessage(t.benchmarks.evaluatingSubtitle, {
                  rooms: rooms.length,
                  hours: selectedScenario.durationHours,
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={results.length === 0}
              className="studio-glass-card border flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium hover:brightness-110 transition-all self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.benchmarks.exportCsv}</span>
            </button>
          </div>

          {/* Metrics Comparison Table */}
          <div className="studio-glass-panel border rounded-xl overflow-x-auto shadow-lg">
            <table className="w-full text-left border-collapse" data-testid="benchmark-table">
              <thead>
                <tr className={`border-b border-slate-300/70 dark:border-white/10 text-[11px] font-semibold uppercase tracking-wider ${themeSpec.accentTextClass}`}>
                  <th className="py-3 px-4">{t.benchmarks.columns.algorithm}</th>
                  <th className="py-3 px-4 text-right">{t.benchmarks.columns.energy}</th>
                  <th className="py-3 px-4 text-right">{t.benchmarks.columns.comfortDrift}</th>
                  <th className="py-3 px-4 text-right">{t.benchmarks.columns.peakLoad}</th>
                  <th className="py-3 px-4 text-right">{t.benchmarks.columns.tickTime}</th>
                  <th className="py-3 px-4 text-right">{t.benchmarks.columns.settling}</th>
                  <th className="py-3 px-4 text-right">{t.benchmarks.columns.oscillation}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 text-xs">
                {results.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-600 dark:text-slate-400">
                      {t.benchmarks.empty}
                    </td>
                  </tr>
                ) : (
                  results.map((res, idx) => (
                    <tr key={res.algorithmId} className="hover:bg-slate-200/40 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: seriesColors[idx % seriesColors.length] }}
                          aria-hidden="true"
                        />
                        <span>{res.algorithmName}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {res.totalEnergyKwh.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {res.comfortViolationDegHrs.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {res.peakDemandKw.toFixed(2)}
                      </td>
                      <td className={`py-3 px-4 text-right font-mono tabular-nums ${themeSpec.accentTextClass}`}>
                        {res.avgExecTimeUs.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {res.settlingTimeMin.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {res.oscillationIndex.toFixed(3)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {results.some(result => result.vacuum?.length) && (
            <div className="studio-glass-panel overflow-x-auto rounded-xl border p-4">
              <h2 className="mb-2 text-sm font-semibold">{tr ? 'Süpürge sonuçları' : 'Vacuum results'}</h2>
              <table className="w-full text-left text-xs">
                <thead><tr>
                  {['Algorithm', tr ? 'Cihaz' : 'Device', tr ? 'Kapsama' : 'Coverage', 'm²', 's', 'Wh',
                    tr ? 'Çarpışma' : 'Collisions', tr ? 'Şarja dönüş' : 'Dock returns'].map(text => <th key={text} className="p-2">{text}</th>)}
                </tr></thead>
                <tbody>
                  {results.flatMap(result => (result.vacuum ?? []).map(vacuum => (
                    <tr key={result.algorithmId + vacuum.deviceId}>
                      {[result.algorithmName, vacuum.deviceId, vacuum.coveragePct.toFixed(1) + '%', vacuum.areaM2.toFixed(2),
                        vacuum.cleaningSeconds, vacuum.energyWh.toFixed(2), vacuum.collisions, vacuum.dockReturns].map((value, i) =>
                        <td key={i} className="border-t border-slate-500/20 p-2">{value}</td>)}
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          )}

          {/* Comparative Temperature Error SVG Chart */}
          {results.length > 0 && (
            <div className="studio-glass-panel border rounded-xl p-5 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-sm font-semibold">{t.benchmarks.chartTitle}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t.benchmarks.chartSubtitle}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
                  {results.map((res, idx) => (
                    <span key={res.algorithmId} className="flex items-center gap-1.5">
                      <span
                        className="w-3 h-0.5 inline-block"
                        style={{ backgroundColor: seriesColors[idx % seriesColors.length] }}
                      />
                      {res.algorithmName}
                    </span>
                  ))}
                </div>
              </div>

              <div dir="ltr">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-52 overflow-visible"
                role="img"
                aria-label={t.benchmarks.chartTitle}
              >
                {[-4, -2, 0, 2, 4].map((val) => {
                  const y = errToY(val);
                  return (
                    <g key={val}>
                      <line
                        x1={padL}
                        x2={chartW - padR}
                        y1={y}
                        y2={y}
                        stroke={
                          val === 0
                            ? '#64748b'
                            : themeSpec.isLight
                              ? '#cbd5e1'
                              : '#1E293B'
                        }
                        strokeDasharray={val === 0 ? '4 4' : undefined}
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill={themeSpec.isLight ? '#475569' : '#64748B'}
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {val > 0 ? `+${val}°` : `${val}°`}
                      </text>
                    </g>
                  );
                })}

                {results.map((res, idx) => {
                  const pts = res.series
                    .map((pt, sIdx) => {
                      const x =
                        padL +
                        (res.series.length <= 1
                          ? plotW / 2
                          : (sIdx / (res.series.length - 1)) * plotW);
                      const y = errToY(pt.tempErrorC);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polyline
                      key={res.algorithmId}
                      fill="none"
                      stroke={seriesColors[idx % seriesColors.length]}
                      strokeWidth="2"
                      points={pts}
                    />
                  );
                })}
              </svg>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
