import { useEffect, useRef } from 'react';
import type { StudioApi } from '../api/client';
import { DefinitionSchema } from '../domain/experiment';
import { definition, sceneFromDefinition, type Scene } from '../domain/scene';

const SAVE_EVERY_MS = 1500;

const snapshot = (scene: Scene) => {
  try { return JSON.stringify(definition(scene)); } catch { return null; } // an edit that is still incomplete
};

/**
 * Keeps each account's floor plan on the server: loads it after sign-in (or the sample project when
 * nothing was saved) and stores it again whenever it changes.
 */
export function useWorkspace(options: {
  api: StudioApi | null;
  account: string | undefined;
  scene: Scene;
  readOnly: boolean;
  /** Replaces the screen with the given plan, or with the sample project for null. */
  restore: (scene: Scene | null) => void;
}) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    // Whoever signs in next must not see the previous account's plan.
    latest.current.restore(null);
    if (!options.account) return;
    let active = true;
    let busy = false;
    let loaded = false;
    let saved: string | null = null;

    const tick = async () => {
      const { api, scene, readOnly, restore } = latest.current;
      if (!api || busy) return;
      busy = true;
      try {
        if (!loaded) {
          const stored = DefinitionSchema.safeParse((await api.workspace()).definition);
          if (!active) return;
          const next = stored.success ? sceneFromDefinition(stored.data) : null;
          if (next) restore(next);
          // Saving starts only after a successful load, so an outage cannot overwrite the stored plan.
          loaded = true;
          saved = snapshot(next ?? scene);
          return;
        }
        const current = snapshot(scene);
        if (readOnly || !current || current === saved) return;
        await api.saveWorkspace(JSON.parse(current));
        saved = current;
      } catch {
        // Retried on the next tick; an expired session is reported by the session check.
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => { void tick(); }, SAVE_EVERY_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [options.account]);
}
