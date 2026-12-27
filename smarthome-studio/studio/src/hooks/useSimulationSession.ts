
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, type StudioApi } from '../api/client';
import type { EngineFrame, ExperimentDefinition, RunHistory, RunSummary } from '../domain/experiment';
import { applyFrame, definition, sceneFromDefinition, type Scene } from '../domain/scene';

interface SimulationOptions {
  scene: Scene;
  api: StudioApi | null;
  running: boolean;
  speed: number;
  onFrames: (scene: Scene, frames: EngineFrame[], replace: boolean) => void;
  onError: (error: unknown) => void;
}

interface Cursor { run: RunSummary; sceneKey: string }

/** Edits to a running scene are patched into it; a different building starts a new run. */
function sameBuilding(previousKey: string, next: ExperimentDefinition) {
  const previous = JSON.parse(previousKey) as ExperimentDefinition;
  const ids = (value: ExperimentDefinition) => value.rooms.map(room => room.id).join();
  return previous.name === next.name && previous.seed === next.seed && ids(previous) === ids(next);
}

export function useSimulationSession(options: SimulationOptions) {
  const latest = useRef(options);
  latest.current = options;
  const cursor = useRef<Cursor | null>(null);
  const active = useRef(false);
  const revision = useRef(0);
  const [run, setRun] = useState<RunSummary | null>(null);
  const [error, setError] = useState('');

  const clear = useCallback(() => {
    revision.current += 1;
    cursor.current = null;
    setRun(null);
    setError('');
  }, []);

  const step = useCallback(async (ticks = 1, seconds?: number) => {
    const { scene, api, onFrames, onError } = latest.current;
    if (!api || active.current) return;
    active.current = true;
    const tag = revision.current;
    setError('');
    try {
      const input = definition(scene);
      const key = JSON.stringify(input);
      let position = cursor.current;
      let initial: EngineFrame[] = [];
      let replace = false;
      if (position && position.sceneKey !== key && sameBuilding(position.sceneKey, input)) {
        const patched = await api.patch(position.run, input);
        if (tag !== revision.current) return;
        position = { run: patched.run, sceneKey: key };
        cursor.current = position;
        initial = patched.frames;
      } else if (!position || position.sceneKey !== key) {
        const started = await api.createRun(input);
        if (tag !== revision.current) return;
        position = { run: started.run, sceneKey: key };
        cursor.current = position;
        initial = started.frames;
        replace = true;
      }
      const result = ticks > 0 ? await api.step(position.run, ticks, seconds) : { run: position.run, frames: [] };
      if (tag !== revision.current) return;
      // An edit made while the request was in flight wins; it is patched in on the next call.
      if (JSON.stringify(definition(latest.current.scene)) !== key) {
        cursor.current = { run: result.run, sceneKey: key };
        setRun(result.run);
        return;
      }
      const frames = [...initial, ...result.frames];
      if (!frames.length) return;
      const expected = applyFrame(scene, frames.at(-1)!);
      cursor.current = { run: result.run, sceneKey: JSON.stringify(definition(expected)) };
      setRun(result.run);
      onFrames(expected, frames, replace);
      return result.run;
    } catch (failure) {
      if (tag === revision.current) {
        setError(errorMessage(failure));
        onError(failure);
      }
    } finally {
      active.current = false;
    }
  }, []);

  useEffect(() => {
    if (!options.running || !options.api) return;
    // 1x is real time, one simulated second per second; faster speeds advance five seconds at a time.
    const advance = () => { void step(1, options.speed === 1 ? 1 : undefined); };
    advance();
    const timer = window.setInterval(advance, options.speed === 1 ? 1000 : 5000 / options.speed);
    return () => window.clearInterval(timer);
  }, [options.running, options.api, options.speed, step]);

  // Push edits into an existing run right away, even while paused, so the 3D view reacts at once.
  const edited = JSON.stringify([options.scene.rooms, options.scene.devices, options.scene.portals,
    options.scene.environment, options.scene.pipeline]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const position = cursor.current;
      if (!position || active.current) return;
      try {
        if (JSON.stringify(definition(latest.current.scene)) !== position.sceneKey) void step(0);
      } catch { /* an edit that is still incomplete is reported by the next step */ }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [edited, step]);

  const display = useCallback((history: RunHistory, second: number, resume: boolean) => {
    const frames = history.frames.filter(frame => frame.second <= second);
    const frame = frames.at(-1);
    if (!frame) return;
    clear();
    const scene = applyFrame(sceneFromDefinition(history.definition), frame);
    if (resume && frame.second === history.run.currentSecond) {
      cursor.current = { run: history.run, sceneKey: JSON.stringify(definition(scene)) };
      setRun(history.run);
    }
    latest.current.onFrames(scene, frames, true);
  }, [clear]);

  return { run, error, step, clear, display };
}
