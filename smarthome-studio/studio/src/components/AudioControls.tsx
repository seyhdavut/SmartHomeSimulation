import { usePreferences } from '../context/PreferencesContext';
import { isSpeaker } from '../domain/audioLink';
import { defaultTrack, setListenerRoom, useAudioState } from '../hooks/useMusicPlayer';
import type { VirtualDevice } from '../types/studio';

/** Play/stop, track choice and volume for a speaker or music system; tracks come from the `virtual musics` folder. */
export function AudioControls({ device, readOnly, onChange }: {
  device: VirtualDevice;
  readOnly?: boolean;
  onChange: (patch: Partial<VirtualDevice>) => void;
}) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const { tracks, heard, systems, links, rooms, listenerRoom, fromCamera } = useAudioState();
  const speaker = isSpeaker(device);
  const link = speaker ? links[device.id] : undefined;
  const playing = (device.audioCommand ?? device.audio) === 'play';
  const blocked = !device.enabled ? (tr ? 'Kapalı' : 'Off') : device.online === false ? (tr ? 'Çevrimdışı' : 'Offline')
    : device.failed ? (tr ? 'Arızalı' : 'Failed') : '';
  const status = blocked || (speaker && !link ? (tr ? 'Bağlı sistem yok' : 'No linked system')
    : playing ? (tr ? 'Çalıyor' : 'Playing') : (tr ? 'Durdu' : 'Stopped'));
  const track = device.track;
  const volume = device.volume ?? .6;
  const row = 'flex items-center justify-between gap-3';
  const field = 'rounded-md border border-slate-500 bg-slate-900 text-slate-100 px-2 py-1';
  return (
    <div className="space-y-2">
      {speaker && systems.length > 0 && (
        <>
          <label className={row}>
            <span>{tr ? 'Bağlı sistem' : 'Linked system'}</span>
            <select className={field + ' min-w-0 max-w-[11rem]'} disabled={readOnly}
              value={device.source === 'none' ? 'none' : link?.system ?? 'none'}
              onChange={event => onChange({ source: event.target.value })}>
              {systems.map(system => <option key={system.id} value={system.id}>{system.name}</option>)}
              <option value="none">{tr ? 'Bağlı değil' : 'Not linked'}</option>
            </select>
          </label>
          {link && <p className="text-xs opacity-70">{tr
            ? 'Hoparlör yalnızca sistemin yayınını verir. Çal, durdur ve parça seçimi müzik sisteminden yapılır.'
            : 'The speaker only outputs the system\'s stream. Play, stop and track are chosen on the music system.'}</p>}
        </>
      )}
      <div className={row}>
        <span>{tr ? 'Müzik' : 'Music'}: <strong>{status}</strong></span>
        {!speaker && (
          <button type="button" className={field} disabled={readOnly}
            onClick={() => onChange(playing ? { audio: 'pause', audioCommand: 'pause' }
              : { audio: 'play', audioCommand: 'play', enabled: true })}>
            {playing ? (tr ? 'Durdur' : 'Stop') : (tr ? 'Çal' : 'Play')}
          </button>
        )}
      </div>
      {!speaker && (
        <label className={row}>
          <span>{tr ? 'Parça' : 'Track'}</span>
          <select className={field + ' min-w-0 max-w-[11rem]'} disabled={readOnly || !tracks.length}
            value={tracks.some(item => item.id === track) ? track : defaultTrack(tracks) ?? ''}
            onChange={event => onChange({ track: event.target.value })}>
            {!tracks.length && <option value="">{tr ? 'Klasörde müzik yok' : 'No music in the folder'}</option>}
            {tracks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      )}
      <label className="block">
        <span className={row}><span>{tr ? 'Ses düzeyi' : 'Volume'}</span><strong>{Math.round(volume * 100)}%</strong></span>
        <input type="range" className="w-full" min={0} max={1} step={.05} value={volume} disabled={readOnly}
          onChange={event => onChange({ volume: Number(event.target.value) })} />
      </label>
      <label className={row}>
        <span>{tr ? 'Bulunduğunuz oda' : 'You are in'}{fromCamera && (tr ? ' (kameradan)' : ' (from camera)')}</span>
        <select className={field + ' min-w-0 max-w-[11rem]'} value={listenerRoom} disabled={fromCamera}
          onChange={event => setListenerRoom(event.target.value)}>
          {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
        </select>
      </label>
      <div className={row}>
        <span>{tr ? 'Duyulan (odanızdan)' : 'Heard (from your room)'}</span>
        <strong>{tr ? '%' + (heard[device.id] ?? 0) : (heard[device.id] ?? 0) + '%'}</strong>
      </div>
      <p className="text-xs opacity-70">{!speaker && (tr
        ? 'Listeye parça eklemek için dosyayı “virtual musics” klasörüne kopyalayın.'
        : 'To add a track, copy the file into the “virtual musics” folder.')}</p>
    </div>
  );
}
