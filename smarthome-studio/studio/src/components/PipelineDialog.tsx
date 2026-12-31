import { useEffect, useState } from 'react';
import type { StudioApi } from '../api/client';
import { errorMessage } from '../api/client';
import { PipelineSchema, type AlgorithmOption, type Pipeline } from '../domain/experiment';
import { pipelineProblems } from '../domain/pipelineProblems';
import { DeviceCategory, type Room, type VirtualDevice } from '../types/studio';
import { usePreferences } from '../context/PreferencesContext';
import { AlgorithmHelp } from './AlgorithmPicker';
import { RuleList } from './PipelineRules';
import { actionStyle, inputStyle, StudioDialog } from './StudioDialog';

interface PipelineDialogProps {
  api: StudioApi;
  pipeline: Pipeline;
  rooms: Room[];
  devices: VirtualDevice[];
  readOnly: boolean;
  onApply: (pipeline: Pipeline) => void;
  onClose: () => void;
}

const STAGES = [
  ['sensor', 'Sensör okuma', 'Sensor'], ['algorithm', 'Algoritma', 'Algorithm'],
  ['command', 'Komut gönderme', 'Command'], ['metrics', 'Ölçümler (zorunlu)', 'Metrics (required)'],
] as const;

const TURKISH_LABELS: Record<string, string> = {
  manual: 'Elle (yalnız kurallar)', hysteresis: 'Histerezis', proportional: 'Oransal',
  heuristic: 'Sezgisel (heuristic)', 'row-sweep': 'Sıra sıra süpürme', 'nearest-cell': 'En yakın nokta', deadband: 'Ölü bant', gain: 'Kazanç',
};

export function PipelineDialog({ api, pipeline, rooms, devices, readOnly, onApply, onClose }: PipelineDialogProps) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [draft, setDraft] = useState(pipeline);
  const [options, setOptions] = useState<AlgorithmOption[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const loadAlgorithms = () => { void api.algorithms().then(setOptions).catch(failure => setProblems([errorMessage(failure)])); };
  useEffect(() => {
    let active = true;
    void api.algorithms().then(values => { if (active) setOptions(values); })
      .catch(failure => { if (active) setProblems([errorMessage(failure)]); });
    return () => { active = false; };
  }, [api]);

  const change = (next: Partial<Pipeline>) => {
    setDraft(current => ({ ...current, ...next }));
    setProblems([]);
  };

  function sampleRules() {
    const target = devices.find(device => device.category === DeviceCategory.ACTUATOR);
    if (!target) { setProblems([tr ? 'Önce bir aktüatör ekleyin.' : 'Add an actuator first.']); return; }
    change({
      rules: [...draft.rules.filter(rule => rule.id !== 'comfort-example'), {
        id: 'comfort-example', priority: 20,
        when: { op: 'and', items: [
          { op: 'test', source: 'device', id: target.id, metric: 'online', state: true },
          { op: 'or', items: [
            { op: 'test', source: 'room', id: target.roomId, metric: 'temperature', compare: 'gt', value: 25 },
            { op: 'test', source: 'room', id: target.roomId, metric: 'co2', compare: 'gt', value: 900 },
          ] },
        ] },
        actions: [{ deviceId: target.id, power: true, setpoint: 22, fan: .7 }],
      }],
    });
  }

  const apply = () => {
    const found = pipelineProblems(draft, rooms, devices, tr);
    if (found.length) { setProblems(found); return; }
    onApply(PipelineSchema.parse(draft));
    onClose();
  };

  const name = (id: string, fallback: string) => tr ? TURKISH_LABELS[id] ?? fallback : fallback;

  const algorithm = (kind: 'controller' | 'route') => {
    const selection = draft[kind];
    const choices = options.filter(option => option.kind === kind);
    const selected = choices.find(option => option.id === selection.id);
    const schema = selected?.paramSchema ?? [];
    const extra = Object.keys(selection.parameters).filter(key => !schema.some(entry => entry.key === key));
    const setParameter = (key: string, value: number) =>
      change({ [kind]: { ...selection, parameters: { ...selection.parameters, [key]: value } } });
    return (
      <div className="space-y-2">
        <label className="block text-xs font-medium">
          {kind === 'route' ? (tr ? 'Süpürge rotası' : 'Vacuum route') : (tr ? 'Kontrol algoritması' : 'Controller')}
          <select className={inputStyle} value={selection.id}
            onChange={event => {
              const option = choices.find(value => value.id === event.target.value);
              if (option) change({ [kind]: { id: option.id, parameters: { ...option.parameters } } });
            }}>
            {!selected && <option value={selection.id}>{name(selection.id, selection.id)}</option>}
            {choices.map(option => <option key={option.id} value={option.id}>{name(option.id, option.label)}</option>)}
          </select>
        </label>
        <AlgorithmHelp kind={kind} id={selection.id} />
        {schema.map(entry => {
          const value = selection.parameters[entry.key] ?? selected?.parameters[entry.key] ?? entry.min;
          return (
            <label key={entry.key} className="block text-xs">
              <span className="flex justify-between">
                <span>{name(entry.key, entry.label)}</span>
                <strong>{Math.round(value * 100) / 100} {entry.unit}</strong>
              </span>
              <input type="range" className="w-full" min={entry.min} max={entry.max} step={entry.step} value={value}
                onChange={event => setParameter(entry.key, Number(event.target.value))} />
            </label>
          );
        })}
        {extra.map(key => (
          <label key={key} className="block text-xs">{name(key, key)}
            <input type="number" step="any" className={inputStyle}
              value={Number.isNaN(selection.parameters[key]) ? '' : selection.parameters[key]}
              onChange={event => setParameter(key, event.target.value === '' ? NaN : Number(event.target.value))} />
          </label>
        ))}
      </div>
    );
  };

  const heading = 'mb-2 mt-4 text-sm font-semibold';
  return (
    <StudioDialog title={tr ? 'Simülasyon pipeline’ı' : 'Simulation pipeline'} onClose={onClose}>
      <p className="text-sm">
        {tr ? 'Sensörler, algoritma ve komutlar Java motorunda çalışır. Değişiklikler “Uygula” ile simülasyona aktarılır.'
          : 'Sensors, algorithms and commands run in Java. Press Apply to send changes to the simulation.'}
      </p>
      <fieldset disabled={readOnly} className="min-w-0">
        <h3 className={heading}>{tr ? 'Aşamalar (sıra sabittir)' : 'Stages (fixed order)'}</h3>
        <ol className="flex flex-wrap gap-2">
          {STAGES.map(([id, turkish, english], index) => (
            <li key={id}>
              <label className="flex items-center gap-2 rounded-md border border-slate-400/50 px-3 py-1.5 text-sm">
                <input type="checkbox" checked={draft.stages.includes(id)} disabled={id === 'metrics'}
                  onChange={event => change({
                    stages: STAGES.map(stage => stage[0])
                      .filter(stage => stage === id ? event.target.checked : draft.stages.includes(stage)),
                  })} />
                {index + 1}. {tr ? turkish : english}
              </label>
            </li>
          ))}
        </ol>

        <h3 className={heading}>{tr ? 'Algoritmalar' : 'Algorithms'}</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {algorithm('controller')}
          {algorithm('route')}
        </div>
        <button type="button" className={actionStyle + ' mt-2'} onClick={loadAlgorithms}>
          {tr ? 'Algoritmaları yenile' : 'Refresh algorithms'}
        </button>

        <h3 className={heading}>{tr ? 'Kurallar' : 'Rules'}</h3>
        <RuleList tr={tr} rooms={rooms} devices={devices} rules={draft.rules} onChange={rules => change({ rules })} />
        <button type="button" className={actionStyle + ' mt-2'} onClick={sampleRules}>{tr ? 'Örnek kural' : 'Insert sample rule'}</button>

        <h3 className={heading}>{tr ? 'Süpürge engelleri' : 'Vacuum obstacles'}</h3>
        <p className="mb-2 text-xs">{tr ? 'Konum ve boyutlar odanın sol üst köşesinden metre cinsindendir.' : 'Position and size are in metres from the top-left corner of the room.'}</p>
        <div className="overflow-x-auto">
          {draft.obstacles.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {(tr ? ['Oda', 'X (m)', 'Y (m)', 'Genişlik (m)', 'Derinlik (m)', ''] : ['Room', 'X (m)', 'Y (m)', 'Width (m)', 'Depth (m)', ''])
                    .map((title, index) => <th key={index} className="p-1">{title}</th>)}
                </tr>
              </thead>
              <tbody>
                {draft.obstacles.map((obstacle, index) => {
                  const update = (next: Partial<typeof obstacle>) =>
                    change({ obstacles: draft.obstacles.map((old, i) => i === index ? { ...old, ...next } : old) });
                  return (
                    <tr key={index}>
                      <td className="p-1">
                        <select aria-label={(tr ? 'Engel odası ' : 'Obstacle room ') + (index + 1)} className={inputStyle}
                          value={obstacle.roomId} onChange={event => update({ roomId: event.target.value })}>
                          {!rooms.some(room => room.id === obstacle.roomId) && <option value={obstacle.roomId}>{obstacle.roomId}</option>}
                          {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
                        </select>
                      </td>
                      {(['x', 'z', 'width', 'depth'] as const).map(key => (
                        <td key={key} className="p-1">
                          <input type="number" min={0} max={30} step={.1} aria-label={key + ' ' + (index + 1)} className={inputStyle + ' !w-20'}
                            value={Number.isNaN(obstacle[key]) ? '' : obstacle[key]}
                            onChange={event => update({ [key]: event.target.value === '' ? NaN : Number(event.target.value) })} />
                        </td>
                      ))}
                      <td className="p-1">
                        <button type="button" className={actionStyle}
                          onClick={() => change({ obstacles: draft.obstacles.filter((_, i) => i !== index) })}>
                          {tr ? 'Sil' : 'Delete'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <button type="button" className={actionStyle} disabled={!rooms.length || draft.obstacles.length >= 64}
          onClick={() => change({ obstacles: [...draft.obstacles, { roomId: rooms[0].id, x: .5, z: .5, width: 1, depth: 1 }] })}>
          {tr ? '+ Engel ekle' : '+ Add obstacle'}
        </button>
      </fieldset>

      {problems.length > 0 && (
        <ul role="alert" className="my-2 list-disc ps-5 text-sm text-rose-600 dark:text-rose-300">
          {problems.map((problem, index) => <li key={index} className="break-words">{problem}</li>)}
        </ul>
      )}
      {!readOnly && (
        <div className="mt-3 flex gap-2">
          <button type="button" className={actionStyle} onClick={apply}>{tr ? 'Uygula' : 'Apply pipeline'}</button>
          <button type="button" className={actionStyle} onClick={onClose}>{tr ? 'Vazgeç' : 'Cancel'}</button>
        </div>
      )}
    </StudioDialog>
  );
}
