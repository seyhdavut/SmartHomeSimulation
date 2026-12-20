
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { AlgorithmSchema, type AlgorithmOption, type AlgorithmSelection, type ExperimentDefinition } from '../src/domain/experiment';
import { ApiError } from './errors';

const descriptor = AlgorithmSchema.extend({
  label: z.string().trim().min(1).max(100),
  kind: z.enum(['controller', 'route']),
}).refine(entry => entry.artifact !== undefined, 'Plugin requires an artifact');

export const BUILTIN_ALGORITHMS: AlgorithmOption[] = [
  { kind: 'controller', id: 'manual', label: 'Manual', parameters: {} },
  { kind: 'controller', id: 'hysteresis', label: 'Java Hysteresis', parameters: { deadband: .5 } },
  { kind: 'controller', id: 'proportional', label: 'Java Proportional', parameters: { deadband: .1, gain: 1 / 3 } },
  { kind: 'route', id: 'row-sweep', label: 'Java Row Sweep', parameters: {} },
  { kind: 'route', id: 'nearest-cell', label: 'Java Nearest Cell', parameters: {} },
];

export class PluginRegistry {
  constructor(private readonly directory: string) {
    mkdirSync(directory, { recursive: true });
  }

  list(): AlgorithmOption[] {
    const options = [...BUILTIN_ALGORITHMS];
    for (const file of readdirSync(this.directory, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith('.json')) continue;
      const option = descriptor.parse(JSON.parse(readFileSync(join(this.directory, file.name), 'utf8')));
      if (options.some(existing => existing.kind === option.kind && existing.id === option.id)) {
        throw new ApiError(500, 'Duplicate installed algorithm: ' + option.id);
      }
      options.push(option);
    }
    return options;
  }

  freeze(definition: ExperimentDefinition): ExperimentDefinition {
    const options = this.list();
    const pin = (selection: AlgorithmSelection, kind: AlgorithmOption['kind']): AlgorithmSelection => {
      const selected = options.find(option => option.id === selection.id && option.kind === kind);
      if (!selected) throw new ApiError(400, 'Algorithm is not installed: ' + selection.id);
      return { id: selected.id, parameters: { ...selected.parameters, ...selection.parameters }, artifact: selected.artifact };
    };
    const pipeline = definition.pipeline;
    return { ...definition, pipeline: { ...pipeline,
      controller: pin(pipeline.controller, 'controller'), route: pin(pipeline.route, 'route') } };
  }
}
