
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, type StudioApi } from '../api/client';
import type { EngineFrame, RunHistory, RunSummary } from '../domain/experiment';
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

  const step = useCallback(async (ticks = 1) => {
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
      if (!position || position.sceneKey !== key) {
        const started = await api.createRun(input);
        if (tag !== revision.current) return;
        position = { run: started.run, sceneKey: key };
        cursor.current = position;
        initial = started.frames;
        replace = true;
      }
      const result = await api.step(position.run, ticks);
      if (tag !== revision.current || JSON.stringify(definition(latest.current.scene)) !== key) return;
      const expected = applyFrame(scene, result.frames.at(-1)!);
      cursor.current = { run: result.run, sceneKey: JSON.stringify(definition(expected)) };
      setRun(result.run);
      onFrames(expected, [...initial, ...result.frames], replace);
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
    void step();
    const timer = window.setInterval(() => { void step(); }, 5000 / options.speed);
    return () => window.clearInterval(timer);
  }, [options.running, options.api, options.speed, step]);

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
