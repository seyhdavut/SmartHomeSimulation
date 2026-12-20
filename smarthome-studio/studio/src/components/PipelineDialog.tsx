
import { useEffect, useState } from 'react';
import type { StudioApi } from '../api/client';
import { errorMessage } from '../api/client';
import { PipelineSchema, type AlgorithmOption, type Pipeline } from '../domain/experiment';
import type { VirtualDevice } from '../types/studio';
import { DeviceCategory } from '../types/studio';
import { usePreferences } from '../context/PreferencesContext';
import { actionStyle, inputStyle, StudioDialog } from './StudioDialog';

interface PipelineDialogProps {
  api: StudioApi;
  pipeline: Pipeline;
  devices: VirtualDevice[];
  readOnly: boolean;
  onApply: (pipeline: Pipeline) => void;
  onClose: () => void;
}

export function PipelineDialog({ api, pipeline, devices, readOnly, onApply, onClose }: PipelineDialogProps) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [draft, setDraft] = useState(JSON.stringify(pipeline, null, 2));
  const [options, setOptions] = useState<AlgorithmOption[]>([]);
  const [error, setError] = useState('');
  const loadAlgorithms = () => { void api.algorithms().then(setOptions).catch(failure => setError(errorMessage(failure))); };
  useEffect(() => {
    let active = true;
    void api.algorithms().then(values => { if (active) setOptions(values); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [api]);

  const parse = () => PipelineSchema.parse(JSON.parse(draft));
  const edit = (transform: (current: Pipeline) => Pipeline) => {
    try {
      setDraft(JSON.stringify(transform(parse()), null, 2));
      setError('');
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  function sampleRules() {
    const target = devices.find(device => device.category === DeviceCategory.ACTUATOR);
    if (!target) { setError(tr ? 'Önce bir aktüatör ekleyin.' : 'Add an actuator first.'); return; }
    edit(current => ({
      ...current,
      rules: [{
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
    }));
  }

  const apply = () => {
    try { onApply(parse()); onClose(); }
    catch (failure) { setError(errorMessage(failure)); }
  };

  return (
    <StudioDialog title={tr ? 'Simülasyon pipeline’ı' : 'Simulation pipeline'} onClose={onClose}>
      <p className="mb-3 text-sm">
        {tr ? 'Sensörler, algoritma ve komutlar Java motorunda çalışır. Değişiklikler sonraki deneye kaydedilir.'
          : 'Sensors, algorithms and commands run in Java. Changes are saved with the next experiment.'}
      </p>
      <div className="mb-3 flex flex-wrap gap-2">
        {(['controller', 'route'] as const).map(kind => (
          <label key={kind} className="text-xs">
            {kind === 'route' ? (tr ? 'Süpürge rotası' : 'Vacuum route') : (tr ? 'Kontrol algoritması' : 'Controller')}
            <select className={inputStyle} value="" disabled={readOnly}
              onChange={event => {
                const option = options.find(value => value.id === event.target.value && value.kind === kind);
                if (option) edit(current => ({ ...current, [kind]: { id: option.id, parameters: option.parameters } }));
              }}>
              <option value="">{tr ? 'Seç ve JSON’a uygula' : 'Select and apply to JSON'}</option>
              {options.filter(option => option.kind === kind).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
        ))}
        <button type="button" className={actionStyle + ' self-end'} onClick={loadAlgorithms}>
          {tr ? 'Algoritmaları yenile' : 'Refresh algorithms'}
        </button>
      </div>
      <label className="block text-xs font-medium">
        Pipeline JSON
        <textarea aria-label="Pipeline JSON" spellCheck={false} rows={16} readOnly={readOnly} value={draft}
          onChange={event => setDraft(event.target.value)} className={inputStyle + ' mt-1 font-mono'} />
      </label>
      {error && <p role="alert" className="my-2 whitespace-pre-wrap break-words text-sm text-rose-600 dark:text-rose-300">{error}</p>}
      {!readOnly && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={actionStyle} onClick={apply}>{tr ? 'Uygula' : 'Apply pipeline'}</button>
          <button type="button" className={actionStyle} onClick={sampleRules}>{tr ? 'Örnek kural' : 'Insert sample rule'}</button>
          <label className="text-xs">
            {tr ? 'JSON yükle' : 'Import JSON'}
            <input className="ml-2" type="file" accept=".json,application/json" onChange={event => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (file.size > 100_000) { setError(tr ? 'JSON dosyası çok büyük.' : 'JSON file is too large.'); return; }
              void file.text().then(setDraft).catch(failure => setError(errorMessage(failure)));
            }} />
          </label>
        </div>
      )}
    </StudioDialog>
  );
}
