
import { useEffect, useMemo, useRef, useState } from 'react';
import type { StudioApi } from '../api/client';
import { errorMessage } from '../api/client';
import type { EngineFrame, RunHistory, RunSummary } from '../domain/experiment';
import { DefinitionSchema } from '../domain/experiment';
import { usePreferences } from '../context/PreferencesContext';
import { actionStyle, inputStyle, StudioDialog } from './StudioDialog';

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const text = rows.map(row => row.map(value => {
    if (typeof value === 'number') return String(value);
    const guarded = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
    return '"' + guarded.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function csvReport(history: RunHistory) {
  const rows: (string | number)[][] = [
    ['second', 'scope', 'id', 'name', 'power_w', 'energy_kwh'],
  ];
  const rooms = new Map(history.definition.rooms.map(room => [room.id, room.name]));
  const devices = new Map(history.definition.devices.map(device => [device.id, device.name]));
  for (const frame of history.frames) {
    rows.push([frame.second, 'total', '', history.run.name, frame.totalPowerWatts, frame.totalEnergyWh / 1000]);
    for (const room of frame.rooms) rows.push([frame.second, 'room', room.id, rooms.get(room.id) ?? '',
      room.powerWatts, room.energyWh / 1000]);
    for (const device of frame.devices) rows.push([frame.second, 'device', device.id, devices.get(device.id) ?? '',
      device.powerWatts, device.energyWh / 1000]);
  }
  downloadCsv('energy-' + history.run.id + '.csv', rows);
}

function EnergyChart({ frames, selected, label }: { frames: EngineFrame[]; selected: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const samples = useMemo(() => frames.map(frame => {
    const scope = selected.slice(0, selected.indexOf(':'));
    const id = selected.slice(selected.indexOf(':') + 1);
    const measurements = scope === 'room' ? frame.rooms : scope === 'device' ? frame.devices : null;
    const energyWh = measurements ? measurements.find(item => item.id === id)?.energyWh ?? 0 : frame.totalEnergyWh;
    return { second: frame.second, kwh: energyWh / 1000 };
  }), [frames, selected]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const chart = context.canvas;
    context.clearRect(0, 0, chart.width, chart.height);
    const max = Math.max(.001, ...samples.map(sample => sample.kwh));
    const begin = samples[0]?.second ?? 0;
    const end = samples.at(-1)?.second ?? begin;
    const left = 70;
    const bottom = chart.height - 28;
    const height = bottom - 22;
    const width = chart.width - left - 22;
    context.font = '15px system-ui';
    context.lineWidth = 1;
    for (let i = 0; i <= 4; i += 1) {
      const y = bottom - i * height / 4;
      context.strokeStyle = 'rgba(115,135,160,0.4)';
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(chart.width - 22, y);
      context.stroke();
      context.fillStyle = '#7c8da7';
      context.fillText((max * i / 4).toFixed(3), 5, y + 4);
    }
    context.fillText(begin + ' s', left, chart.height - 6);
    context.fillText(end + ' s', chart.width - 83, chart.height - 6);
    context.strokeStyle = '#0ea5c3';
    context.fillStyle = '#0ea5c3';
    context.lineWidth = 3;
    context.beginPath();
    samples.forEach((sample, index) => {
      const x = left + (sample.second - begin) / Math.max(1, end - begin) * width;
      const y = bottom - sample.kwh / max * height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
      context.fillRect(x - 2, y - 2, 4, 4);
    });
    context.stroke();
  }, [samples]);
  return <canvas ref={canvas} width={780} height={210} className="w-full" role="img" aria-label={label} />;
}

interface ExperimentProps {
  api: StudioApi;
  currentRun?: string;
  readOnly: boolean;
  onDisplay: (history: RunHistory, second: number, resume: boolean) => void;
  onClose: () => void;
}

export function ExperimentDialog({ api, currentRun, readOnly, onDisplay, onClose }: ExperimentProps) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [history, setHistory] = useState<RunHistory>();
  const [scope, setScope] = useState('total');
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const frame = history?.frames[index];

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await api.runs();
        if (!active) return;
        setRuns(data);
        const selected = data.find(run => run.id === currentRun) ?? data[0];
        if (selected) {
          const saved = await api.history(selected.id);
          if (!active) return;
          setHistory(saved);
          setIndex(saved.frames.length - 1);
        }
      } catch (failure) { if (active) setError(errorMessage(failure)); }
    })();
    return () => { active = false; };
  }, [api, currentRun]);

  useEffect(() => {
    if (!playing || !history) return;
    const timer = window.setInterval(() => {
      setIndex(previous => {
        if (previous + 1 >= history.frames.length) return 0;
        return previous + 1;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [playing, history]);

  async function load(action: () => Promise<RunHistory>, defaultIndex: 'start' | 'end' = 'end') {
    setBusy(true);
    setPlaying(false);
    setError('');
    try {
      const saved = await action();
      if (saved.frames.length === 0) { setError(tr ? 'Başka kare yok.' : 'No more frames.'); return; }
      setHistory(saved);
      setIndex(defaultIndex === 'start' ? 0 : saved.frames.length - 1);
      setScope('total');
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  const show = (resume: boolean) => {
    if (!history || !frame) return;
    onDisplay(history, frame.second, resume);
    onClose();
  };

  return (
    <StudioDialog title={tr ? 'Deney geçmişi ve enerji' : 'Experiments and energy'} onClose={onClose}>
      <label className="block text-xs">
        {tr ? 'Kayıtlı deney' : 'Saved experiment'}
        <select className={inputStyle} value={history?.run.id ?? ''} disabled={busy} onChange={event => {
          const id = event.target.value;
          if (id) void load(() => api.history(id));
        }}>
          <option value="">{tr ? 'Deney seç' : 'Select experiment'}</option>
          {runs.map(run => <option key={run.id} value={run.id}>{run.name} · {new Date(run.createdAt).toLocaleString()} · {run.currentSecond} s</option>)}
        </select>
      </label>
      {!readOnly && (
        <label className="mt-3 block text-xs">
          {tr ? 'Deney JSON’u içe aktar' : 'Import experiment JSON'}
          <input type="file" accept=".json,application/json" className="ml-2" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              if (file.size > 500_000) {
                setError(tr ? 'Deney dosyası çok büyük.' : 'Experiment file is too large.');
                return;
              }
              void load(async () => {
                const imported = await api.createRun(DefinitionSchema.parse(JSON.parse(await file.text())));
                setRuns(previous => [imported.run, ...previous]);
                return imported;
              });
            }} />
        </label>
      )}
      {runs.length === 0 && <p className="mt-3 text-sm">{tr ? 'Geçmiş için simülasyonu çalıştırın.' : 'Run the simulation to create an experiment.'}</p>}
      {history && frame && (
        <>
          <div className="my-3 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy} className={actionStyle} onClick={() => setPlaying(value => !value)}>
              {playing ? (tr ? 'Duraklat' : 'Pause replay') : (tr ? 'Replay oynat' : 'Play replay')}
            </button>
            <button type="button" disabled={busy} className={actionStyle} onClick={() => show(false)}>
              {tr ? 'Kareyi 3B’de göster' : 'Show frame in 3D'}
            </button>
            {!readOnly && (
              <>
                <button type="button" disabled={busy || frame.second !== history.run.currentSecond}
                  className={actionStyle} onClick={() => show(true)}>{tr ? 'Son kayıttan devam et' : 'Resume checkpoint'}</button>
                <button type="button" disabled={busy} className={actionStyle} onClick={() => {
                  void load(async () => {
                    const replay = await api.reproduce(history.run.id);
                    setRuns(previous => [replay.run, ...previous]);
                    return replay;
                  });
                }}>{tr ? 'Aynı girdilerle yeniden çalıştır' : 'Rerun recorded inputs'}</button>
              </>
            )}
            <button type="button" className={actionStyle} onClick={() => csvReport(history)}>CSV</button>
          </div>
          <label className="block text-xs">
            {tr ? 'Replay zamanı' : 'Replay time'} · {frame.second} s / {history.run.currentSecond} s
            <input className="block w-full" type="range" min={0} max={history.frames.length - 1} value={index}
              onChange={event => { setPlaying(false); setIndex(Number(event.target.value)); }} />
          </label>
          <div className="my-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={actionStyle} onClick={() => void load(() => api.history(history.run.id, -1), 'start')}>
              {tr ? 'Başlangıçtaki kareler' : 'Frames from start'}
            </button>
            <button type="button" disabled={busy || history.frames.at(-1)?.second === history.run.currentSecond} className={actionStyle}
              onClick={() => void load(() => api.history(history.run.id, history.frames.at(-1)?.second), 'start')}>
              {tr ? 'Sonraki kareler' : 'Next frames'}
            </button>
          </div>
          <label className="block text-xs">
            {tr ? 'Enerji grafiği (kWh)' : 'Energy chart (kWh)'}
            <select className={inputStyle} value={scope} onChange={event => setScope(event.target.value)}>
              <option value="total">{tr ? 'Toplam' : 'Total'}</option>
              {history.definition.rooms.map(room => <option key={room.id} value={'room:' + room.id}>{room.name}</option>)}
              {history.definition.devices.map(device => <option key={device.id} value={'device:' + device.id}>{device.name}</option>)}
            </select>
          </label>
          <EnergyChart frames={history.frames} selected={scope} label={tr ? 'Zamana göre enerji' : 'Energy over time'} />
          <p className="text-sm">{(frame.totalEnergyWh / 1000).toFixed(4)} kWh · {(frame.totalPowerWatts / 1000).toFixed(3)} kW</p>
          {frame.vacuum.map(vacuum => (
            <p key={vacuum.deviceId} className="mt-2 text-sm">
              {history.definition.devices.find(device => device.id === vacuum.deviceId)?.name ?? vacuum.deviceId}
              {' · '}{tr ? 'Kapsama' : 'Coverage'} {vacuum.coveragePct.toFixed(1)}% / {vacuum.areaM2.toFixed(2)} m²
              {' · '}{vacuum.cleaningSeconds} s · {vacuum.energyWh.toFixed(3)} Wh · {vacuum.collisions} {tr ? 'çarpışma' : 'collisions'}
              {' · '}{vacuum.dockReturns} {tr ? 'şarja dönüş' : 'dock returns'} · {vacuum.status}
            </p>
          ))}
          <details className="mt-3 text-sm">
            <summary>{tr ? 'Olay geçmişi' : 'Event history'} · {history.frames.reduce((sum, item) => sum + item.events.length, 0)}</summary>
            <ol className="max-h-48 overflow-y-auto font-mono text-xs">
              {history.frames.filter(item => item.second <= frame.second).flatMap(item => item.events.map((event, i) =>
                <li key={item.second + '-' + i}>{event.second} s · {event.category} · {event.message}</li>))}
            </ol>
          </details>
          <details className="mt-2 text-sm">
            <summary>{tr ? 'Kaydedilmiş deney girdileri' : 'Recorded experiment inputs'}</summary>
            <pre className="max-h-48 overflow-auto text-xs">{JSON.stringify(history.definition, null, 2)}</pre>
          </details>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-rose-600 dark:text-rose-300">{error}</p>}
    </StudioDialog>
  );
}
