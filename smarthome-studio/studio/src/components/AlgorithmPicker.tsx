import { usePreferences } from '../context/PreferencesContext';
import type { VirtualDevice } from '../types/studio';

export type AlgorithmKind = 'controller' | 'route';

/** id, Turkish name, English name, Turkish explanation, English explanation. */
const INFO: Record<AlgorithmKind, [string, string, string, string, string][]> = {
  controller: [
    ['heuristic', 'Sezgisel (heuristic)', 'Heuristic',
      'Deneyime dayalı basit kurallar: hedeften 1,5 °C uzaksa tam güç, yaklaşınca yarım, hedefte düşük güçte tutar. Hızlı sonuç verir, en iyisini garanti etmez.',
      'Rules of thumb: full power when more than 1.5 °C away, half when close, low power to hold. Quick, but not guaranteed to be optimal.'],
    ['hysteresis', 'Histerezis (aç/kapa)', 'Hysteresis (on/off)',
      'Hedefin biraz dışına çıkınca açar, öbür tarafa geçince kapatır. Sık aç-kapa yapmaz; sıcaklık hedef çevresinde dalgalanır.',
      'Switches on past one edge of a band and off past the other. Few switchings, but the temperature swings around the target.'],
    ['proportional', 'Oransal', 'Proportional',
      'Hedeften ne kadar uzaksa fan o kadar güçlü çalışır. Daha dengeli sıcaklık verir.',
      'Fan power grows with the distance from the target. Gives a steadier temperature.'],
  ],
  route: [
    ['heuristic', 'Sezgisel (heuristic)', 'Heuristic',
      'Yakındaki yerler arasından köşe ve kenarda kalanları önce temizler; sona dağınık parça bırakmamaya çalışır. En iyisini garanti etmez.',
      'Among nearby spots, cleans corners and edges first so no scraps are left over. Not guaranteed to be optimal.'],
    ['row-sweep', 'Sıra sıra süpürme', 'Row sweep',
      'Odayı satır satır gezer. Düzenli ve tahmin edilebilir; engelli odada boşa yol yapar.',
      'Goes row by row. Predictable, but wastes travel around obstacles.'],
    ['nearest-cell', 'En yakın nokta', 'Nearest cell',
      'Hep en yakın kirli yere gider. Anlık yol kısadır, ama geride kalan parçalar için geri döner.',
      'Always heads to the closest dirty spot. Short steps, but returns for leftovers.'],
  ],
};

/** Which choice a device understands, if any. */
export function algorithmKind(device: Pick<VirtualDevice, 'type' | 'model'>): AlgorithmKind | null {
  const kind = device.model?.kind;
  if (kind) return kind === 'AC' || kind === 'HEATER' ? 'controller' : kind === 'VACUUM' ? 'route' : null;
  if (device.type === 'hvac_heat_pump' || device.type === 'radiant_heater') return 'controller';
  return device.type === 'robot_vacuum' ? 'route' : null;
}

export function AlgorithmHelp({ kind, id }: { kind: AlgorithmKind; id?: string }) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const selected = INFO[kind].find(entry => entry[0] === id);
  return (
    <div className="text-xs opacity-80">
      <p>{selected ? selected[tr ? 3 : 4]
        : id ? '' : tr ? 'Pipeline penceresindeki genel seçim uygulanır.' : 'Uses the choice made in the Pipeline window.'}</p>
      <details>
        <summary className="cursor-pointer underline">{tr ? 'Hangisini seçmeliyim?' : 'Which one should I pick?'}</summary>
        <dl className="mt-1 space-y-1">
          {INFO[kind].map(entry => (
            <div key={entry[0]}>
              <dt className="font-semibold">{entry[tr ? 1 : 2]}</dt>
              <dd>{entry[tr ? 3 : 4]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

export function AlgorithmPicker({ kind, value, disabled, onChange }: {
  kind: AlgorithmKind;
  value: VirtualDevice['algorithm'];
  disabled?: boolean;
  onChange: (value: VirtualDevice['algorithm']) => void;
}) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  return (
    <div className="space-y-1">
      <label className="block">
        <span className="font-semibold">{kind === 'route' ? (tr ? 'Gezinme yöntemi' : 'Route method') : (tr ? 'Algoritma' : 'Algorithm')}</span>
        <select className="mt-1 w-full rounded-md border border-slate-500 bg-slate-900 px-2 py-1 text-slate-100"
          value={value ?? ''} disabled={disabled}
          onChange={event => onChange((event.target.value || undefined) as VirtualDevice['algorithm'])}>
          <option value="">{tr ? 'Genel ayarı kullan' : 'Use the general setting'}</option>
          {INFO[kind].map(entry => <option key={entry[0]} value={entry[0]}>{entry[tr ? 1 : 2]}</option>)}
        </select>
      </label>
      <AlgorithmHelp kind={kind} id={value} />
    </div>
  );
}
