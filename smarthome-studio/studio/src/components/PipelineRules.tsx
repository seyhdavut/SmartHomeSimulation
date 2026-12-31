import type { Expression, Pipeline } from '../domain/experiment';
import { commandsFor, type RuleAction } from '../domain/pipelineProblems';
import { DeviceCategory, type Room, type VirtualDevice } from '../types/studio';
import { actionStyle, inputStyle } from './StudioDialog';

type Rule = Pipeline['rules'][number];
type Test = Extract<Expression, { op: 'test' }>;
interface Context { tr: boolean; rooms: Room[]; devices: VirtualDevice[] }

const field = inputStyle + ' !w-auto max-w-full';
const COMPARE = { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=' } as const;
const ROOM_METRICS = {
  temperature: ['Sıcaklık (°C)', 'Temperature (°C)'], humidity: ['Nem (%)', 'Humidity (%)'], co2: ['CO2 (ppm)', 'CO2 (ppm)'],
  lux: ['Işık (lux)', 'Light (lux)'], energyWh: ['Enerji (Wh)', 'Energy (Wh)'], noise: ['Ses (dB)', 'Sound (dB)'],
} as const;
const DEVICE_METRICS = { on: ['Açık', 'On'], online: ['Çevrimiçi', 'Online'], failed: ['Arızalı', 'Failed'] } as const;
const COMMANDS = { return_to_dock: ['Şarja dön', 'Return to dock'], play: ['Oynat', 'Play'], pause: ['Duraklat', 'Pause'] } as const;

const numberValue = (value: number | undefined) => value === undefined || Number.isNaN(value) ? '' : value;
const readNumber = (text: string) => text === '' ? NaN : Number(text);

function newTest(source: Test['source'], { rooms, devices }: Context): Test {
  if (source === 'room') return { op: 'test', source, id: rooms[0]?.id ?? '', metric: 'temperature', compare: 'gt', value: 25 };
  if (source === 'sensor') {
    return { op: 'test', source, id: devices.find(device => device.category === DeviceCategory.SENSOR)?.id ?? '', metric: 'value', compare: 'gt', value: 0 };
  }
  return { op: 'test', source, id: devices[0]?.id ?? '', metric: 'on', state: true };
}

function TargetSelect({ label, value, items, context, onChange }: {
  label: string; value: string; items: { id: string; name: string }[]; context: Context; onChange: (id: string) => void;
}) {
  return (
    <select aria-label={label} className={field} value={value} onChange={event => onChange(event.target.value)}>
      {!items.some(item => item.id === value) && (
        <option value={value}>{value ? (context.tr ? 'Silinmiş: ' : 'Missing: ') + value : (context.tr ? 'Seçin' : 'Select')}</option>
      )}
      {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
  );
}

function ConditionEditor({ node, context, onChange, onRemove }: {
  node: Expression; context: Context; onChange: (node: Expression) => void; onRemove?: () => void;
}) {
  const { tr, rooms, devices } = context;
  const text = (pair: readonly [string, string]) => pair[tr ? 0 : 1];
  const remove = onRemove && (
    <button type="button" className={actionStyle} onClick={onRemove}>{tr ? 'Kaldır' : 'Remove'}</button>
  );

  if (node.op !== 'test') {
    const add = (item: Expression) => onChange({ ...node, items: [...node.items, item] });
    return (
      <div className="space-y-2 rounded-md border border-slate-400/50 p-2">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={tr ? 'Grup türü' : 'Group type'} className={field} value={node.op}
            onChange={event => onChange({ ...node, op: event.target.value as 'and' | 'or' })}>
            <option value="and">{tr ? 'Tümü sağlanırsa (VE)' : 'All of these (AND)'}</option>
            <option value="or">{tr ? 'Herhangi biri sağlanırsa (VEYA)' : 'Any of these (OR)'}</option>
          </select>
          {remove}
        </div>
        <div className="space-y-2 ps-3">
          {node.items.map((item, index) => (
            <ConditionEditor key={index} node={item} context={context}
              onChange={next => onChange({ ...node, items: node.items.map((old, i) => i === index ? next : old) })}
              onRemove={node.items.length > 1 ? () => onChange({ ...node, items: node.items.filter((_, i) => i !== index) }) : undefined} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2 ps-3">
          <button type="button" className={actionStyle} disabled={node.items.length >= 12}
            onClick={() => add(newTest('room', context))}>{tr ? '+ Koşul' : '+ Condition'}</button>
          <button type="button" className={actionStyle} disabled={node.items.length >= 12}
            onClick={() => add({ op: node.op === 'and' ? 'or' : 'and', items: [newTest('room', context)] })}>
            {tr ? '+ Alt grup' : '+ Subgroup'}
          </button>
        </div>
      </div>
    );
  }

  const targets = node.source === 'room' ? rooms
    : node.source === 'sensor' ? devices.filter(device => device.category === DeviceCategory.SENSOR) : devices;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={tr ? 'Kaynak' : 'Source'} className={field} value={node.source}
        onChange={event => onChange(newTest(event.target.value as Test['source'], context))}>
        <option value="room">{tr ? 'Oda' : 'Room'}</option>
        <option value="sensor">{tr ? 'Sensör' : 'Sensor'}</option>
        <option value="device">{tr ? 'Cihaz durumu' : 'Device state'}</option>
      </select>
      <TargetSelect label={tr ? 'Hedef' : 'Target'} value={node.id} items={targets} context={context}
        onChange={id => onChange({ ...node, id })} />
      {node.source === 'device' ? (
        <>
          <select aria-label={tr ? 'Durum' : 'State'} className={field} value={node.metric}
            onChange={event => onChange({ ...node, metric: event.target.value as typeof node.metric })}>
            {Object.entries(DEVICE_METRICS).map(([id, label]) => <option key={id} value={id}>{text(label)}</option>)}
          </select>
          <select aria-label={tr ? 'Değer' : 'Value'} className={field} value={String(node.state)}
            onChange={event => onChange({ ...node, state: event.target.value === 'true' })}>
            <option value="true">{tr ? 'ise' : 'is true'}</option>
            <option value="false">{tr ? 'değilse' : 'is false'}</option>
          </select>
        </>
      ) : (
        <>
          {node.source === 'room' ? (
            <select aria-label={tr ? 'Ölçüm' : 'Metric'} className={field} value={node.metric}
              onChange={event => onChange({ ...node, metric: event.target.value as typeof node.metric })}>
              {Object.entries(ROOM_METRICS).map(([id, label]) => <option key={id} value={id}>{text(label)}</option>)}
            </select>
          ) : <span className="text-sm">{tr ? 'ölçümü' : 'reading'}</span>}
          <select aria-label={tr ? 'Karşılaştırma' : 'Comparison'} className={field} value={node.compare}
            onChange={event => onChange({ ...node, compare: event.target.value as typeof node.compare })}>
            {Object.entries(COMPARE).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <input type="number" step="any" aria-label={tr ? 'Eşik değeri' : 'Threshold'} className={inputStyle + ' !w-24'}
            value={numberValue(node.value)} onChange={event => onChange({ ...node, value: readNumber(event.target.value) })} />
        </>
      )}
      {remove}
    </div>
  );
}

function ActionEditor({ action, context, onChange, onRemove }: {
  action: RuleAction; context: Context; onChange: (action: RuleAction) => void; onRemove?: () => void;
}) {
  const { tr, devices } = context;
  const commands = commandsFor(devices.find(device => device.id === action.deviceId));
  const patch = (next: Partial<RuleAction>) => {
    const merged = { ...action, ...next };
    for (const key of Object.keys(merged) as (keyof RuleAction)[]) if (merged[key] === undefined) delete merged[key];
    onChange(merged);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TargetSelect label={tr ? 'Eylem cihazı' : 'Action device'} value={action.deviceId}
        items={devices.filter(device => device.category === DeviceCategory.ACTUATOR)} context={context}
        onChange={deviceId => patch({
          deviceId,
          command: action.command && commandsFor(devices.find(device => device.id === deviceId)).includes(action.command) ? action.command : undefined,
        })} />
      <select aria-label={tr ? 'Güç' : 'Power'} className={field}
        value={action.power === undefined ? '' : String(action.power)}
        onChange={event => patch({ power: event.target.value === '' ? undefined : event.target.value === 'true' })}>
        <option value="">{tr ? 'Güç: değiştirme' : 'Power: unchanged'}</option>
        <option value="true">{tr ? 'Aç' : 'Turn on'}</option>
        <option value="false">{tr ? 'Kapat' : 'Turn off'}</option>
      </select>
      {([
        ['setpoint', tr ? 'Hedef °C' : 'Setpoint °C', 5, 45, 1],
        ['fan', tr ? 'Fan %' : 'Fan %', 0, 100, 100],
      ] as const).map(([key, label, min, max, scale]) => (
        <label key={key} className="flex items-center gap-1 text-xs">
          {label}
          <input type="number" min={min} max={max} step={key === 'fan' ? 5 : .5} placeholder="—" className={inputStyle + ' !w-20'}
            value={numberValue(action[key] === undefined ? undefined : Math.round(action[key]! * scale * 100) / 100)}
            onChange={event => patch({ [key]: event.target.value === '' ? undefined : Number(event.target.value) / scale })} />
        </label>
      ))}
      {(commands.length > 0 || action.command) && (
        <select aria-label={tr ? 'Komut' : 'Command'} className={field} value={action.command ?? ''}
          onChange={event => patch({ command: (event.target.value || undefined) as RuleAction['command'] })}>
          <option value="">{tr ? 'Komut yok' : 'No command'}</option>
          {[...new Set([...commands, ...(action.command ? [action.command] : [])])].map(command => (
            <option key={command} value={command}>{COMMANDS[command][tr ? 0 : 1]}</option>
          ))}
        </select>
      )}
      {onRemove && <button type="button" className={actionStyle} onClick={onRemove}>{tr ? 'Kaldır' : 'Remove'}</button>}
    </div>
  );
}

export function RuleList({ rules, onChange, ...context }: Context & { rules: Rule[]; onChange: (rules: Rule[]) => void }) {
  const { tr, devices } = context;
  const actuator = devices.find(device => device.category === DeviceCategory.ACTUATOR);
  const add = () => {
    let number = rules.length + 1;
    while (rules.some(rule => rule.id === 'rule-' + number)) number += 1;
    onChange([...rules, {
      id: 'rule-' + number, priority: 10, when: { op: 'and', items: [newTest('room', context)] },
      actions: [{ deviceId: actuator?.id ?? '', power: true }],
    }]);
  };
  return (
    <div className="space-y-3">
      {rules.length === 0 && <p className="text-sm">{tr ? 'Henüz kural yok.' : 'No rules yet.'}</p>}
      {rules.map((rule, index) => {
        const update = (next: Partial<Rule>) => onChange(rules.map((old, i) => i === index ? { ...old, ...next } : old));
        return (
          <fieldset key={index} className="space-y-2 rounded-lg border border-slate-400/50 p-3">
            <legend className="px-1 text-sm font-semibold">{tr ? 'Kural' : 'Rule'} {index + 1}</legend>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">{tr ? 'Kural adı' : 'Rule name'}
                <input className={inputStyle} value={rule.id} onChange={event => update({ id: event.target.value })} />
              </label>
              <label className="text-xs">{tr ? 'Öncelik (büyük olan kazanır)' : 'Priority (higher wins)'}
                <input type="number" min={0} max={10000} step={1} className={inputStyle} value={numberValue(rule.priority)}
                  onChange={event => update({ priority: readNumber(event.target.value) })} />
              </label>
              <button type="button" className={actionStyle} onClick={() => onChange(rules.filter((_, i) => i !== index))}>
                {tr ? 'Kuralı sil' : 'Delete rule'}
              </button>
            </div>
            <p className="text-xs font-semibold">{tr ? 'EĞER' : 'IF'}</p>
            <ConditionEditor node={rule.when} context={context} onChange={when => update({ when })} />
            {rule.when.op === 'test' && (
              <button type="button" className={actionStyle} onClick={() => update({ when: { op: 'and', items: [rule.when] } })}>
                {tr ? '+ Başka koşul ekle' : '+ Add another condition'}
              </button>
            )}
            <p className="text-xs font-semibold">{tr ? 'İSE' : 'THEN'}</p>
            {rule.actions.map((action, position) => (
              <ActionEditor key={position} action={action} context={context}
                onChange={next => update({ actions: rule.actions.map((old, i) => i === position ? next : old) })}
                onRemove={rule.actions.length > 1 ? () => update({ actions: rule.actions.filter((_, i) => i !== position) }) : undefined} />
            ))}
            <button type="button" className={actionStyle} disabled={rule.actions.length >= 12}
              onClick={() => update({ actions: [...rule.actions, { deviceId: actuator?.id ?? '', power: true }] })}>
              {tr ? '+ Eylem' : '+ Action'}
            </button>
          </fieldset>
        );
      })}
      <button type="button" className={actionStyle} disabled={rules.length >= 48} onClick={add}>{tr ? '+ Kural ekle' : '+ Add rule'}</button>
    </div>
  );
}
