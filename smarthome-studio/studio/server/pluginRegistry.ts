
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { AlgorithmSchema, type AlgorithmOption, type AlgorithmParamSchema, type AlgorithmSelection, type ExperimentDefinition } from '../src/domain/experiment';
import { ApiError } from './errors';

const paramSchemaEntry = z.object({
  key: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(100),
  min: z.number(), max: z.number(), step: z.number().positive(), unit: z.string().max(16),
});

const descriptor = AlgorithmSchema.extend({
  label: z.string().trim().min(1).max(100),
  kind: z.enum(['controller', 'route']),
  paramSchema: z.array(paramSchemaEntry).max(12).optional(),
}).refine(entry => entry.artifact !== undefined, 'Plugin requires an artifact');

const DEADBAND: AlgorithmParamSchema = { key: 'deadband', label: 'Deadband', min: .05, max: 5, step: .05, unit: '°C' };
const GAIN: AlgorithmParamSchema = { key: 'gain', label: 'Gain', min: .02, max: 2, step: .01, unit: '' };

export const BUILTIN_ALGORITHMS: AlgorithmOption[] = [
  { kind: 'controller', id: 'manual', label: 'Manual', parameters: {} },
  { kind: 'controller', id: 'hysteresis', label: 'Java Hysteresis', parameters: { deadband: .5 }, paramSchema: [DEADBAND] },
  { kind: 'controller', id: 'proportional', label: 'Java Proportional', parameters: { deadband: .1, gain: 1 / 3 }, paramSchema: [DEADBAND, GAIN] },
  { kind: 'controller', id: 'heuristic', label: 'Java Heuristic', parameters: {} },
  { kind: 'route', id: 'heuristic', label: 'Java Heuristic', parameters: {} },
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
