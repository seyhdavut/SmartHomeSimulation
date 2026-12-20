
import { useEffect, useRef, useState } from 'react';
import { errorMessage, type StudioApi, type Track } from '../api/client';
import { usePreferences } from '../context/PreferencesContext';
import { DeviceType, type VirtualDevice } from '../types/studio';
import { actionStyle, inputStyle } from './StudioDialog';

export function MusicPlayer({ api, devices }: { api: StudioApi; devices: VirtualDevice[] }) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [tracks, setTracks] = useState<Track[]>([]);
  const [track, setTrack] = useState('');
  const [target, setTarget] = useState('');
  const [url, setUrl] = useState('');
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(.5);
  const [error, setError] = useState('');
  const audio = useRef<HTMLAudioElement>(null);
  const speakers = devices.filter(device => device.type === DeviceType.SMART_SPEAKER || device.type === DeviceType.MUSIC_SYSTEM);
  const device = speakers.find(speaker => speaker.id === target);
  const available = Boolean(device?.enabled && device.online !== false && !device.failed && device.faultInjected !== 'stuck_valve');
  const command = device?.audioCommand;
  useEffect(() => { if (audio.current) audio.current.volume = volume; }, [volume]);

  useEffect(() => {
    let active = true;
    void api.tracks().then(value => { if (active) setTracks(value); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!track) return;
    let active = true;
    let resource = '';
    void api.track(track).then(blob => {
      if (!active) return;
      resource = URL.createObjectURL(blob);
      setUrl(resource);
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => {
      active = false;
      if (resource) URL.revokeObjectURL(resource);
    };
  }, [api, track]);

  useEffect(() => {
    if (!available || command === 'pause') audio.current?.pause();
    if (available && command === 'play' && url) {
      void audio.current?.play().catch(failure => setError(errorMessage(failure)));
    }
  }, [available, command, url]);

  return (
    <section className="studio-glass-panel space-y-3 rounded-xl border p-4">
      <h2 className="font-medium">{tr ? 'Sanal müzik sistemi' : 'Virtual music system'}</h2>
      <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
        <div>
          <label className="block text-xs" htmlFor="audio-device">{tr ? 'Ses cihazı' : 'Audio device'}</label>
          <select id="audio-device" className={inputStyle} value={target} onChange={event => {
            audio.current?.pause();
            setTarget(event.target.value);
          }}>
            <option value="">{tr ? 'Cihaz seç' : 'Select device'}</option>
            {speakers.map(speaker => <option key={speaker.id} value={speaker.id}>{speaker.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs" htmlFor="audio-track">{tr ? 'Parça' : 'Track'}</label>
          <select id="audio-track" className={inputStyle} value={track} onChange={event => {
            setError('');
            setUrl('');
            setTrack(event.target.value);
          }}>
            <option value="">{tr ? 'Parça seç' : 'Select track'}</option>
            {tracks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <button type="button" className={actionStyle + ' self-end'} onClick={() => {
          void api.tracks().then(setTracks).catch(failure => setError(errorMessage(failure)));
        }}>{tr ? 'Listeyi yenile' : 'Refresh tracks'}</button>
      </div>
      {speakers.length === 0 && <p className="text-sm">{tr ? 'Kat planına hoparlör veya müzik sistemi ekleyin.' : 'Add a speaker or music system to the blueprint.'}</p>}
      {tracks.length === 0 && <p className="text-sm">{tr ? 'virtual musics klasörüne .wav veya .waw ekleyin.' : 'Add .wav or .waw files to virtual musics.'}</p>}
      {device && !available && <p className="text-sm">{tr ? 'Seçilen cihaz oynatmaya hazır değil.' : 'The selected device is unavailable for playback.'}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={!available || !url} type="button" className={actionStyle} onClick={() => {
          if (playing) audio.current?.pause();
          else void audio.current?.play().catch(failure => setError(errorMessage(failure)));
        }}>
          {playing ? (tr ? 'Duraklat' : 'Pause music') : (tr ? 'Oynat' : 'Play music')}
        </button>
        <label className="text-xs flex items-center gap-2">
          {tr ? 'Ses düzeyi' : 'Volume'}
          <input type="range" min={0} max={1} step={.01} value={volume}
            onChange={event => setVolume(event.target.valueAsNumber)} />
        </label>
      </div>
      <audio ref={audio} src={available && url ? url : undefined}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onError={() => { if (available && url) setError(tr ? 'Parça oynatılamadı.' : 'Audio could not be played.'); }} />
      {error && <p role="alert" className="text-sm">{error}</p>}
    </section>
  );
}
