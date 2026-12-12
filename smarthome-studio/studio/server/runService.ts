
import { performance } from 'node:perf_hooks';
import type { EngineFrame, ExperimentDefinition } from '../src/domain/experiment';
import type { BenchmarkResult } from '../src/types/studio';
import type { Role } from './accounts';
import { ApiError } from './errors';
import type { SimulationEngine } from './javaEngine';
import { PluginRegistry } from './pluginRegistry';
import { RunRepository } from './runRepository';
import { parseDefinition } from './validateExperiment';

export const LIVE_INTERVAL = 5;
const MAX_SECONDS = 43_200;

interface Operator {
  id: string;
  role: Role;
}

export class RunService {
  constructor(private readonly repository: RunRepository, private readonly engine: SimulationEngine,
              private readonly plugins: PluginRegistry) {}

  async start(operator: Operator, input: unknown) {
    const definition = this.plugins.freeze(parseDefinition(input));
    const initial = await this.engine.advance(definition, 0, 1);
    const run = this.repository.create(operator.id, definition, this.engine.version, null, [initial]);
    return { run, definition, frames: initial.frames };
  }

  async advance(operator: Operator, id: string, expected: number, ticks: number) {
    const run = this.repository.get(id);
    if (run.ownerId !== operator.id && operator.role !== 'admin') throw new ApiError(403, 'Only the run owner can advance it.');
    if (run.engineVersion !== this.engine.version) throw new ApiError(409, 'Rebuild the recorded Java engine version before continuing this run.');
    if (run.currentSecond !== expected) throw new ApiError(409, 'Experiment advanced in another session. Reload its latest checkpoint.');
    const seconds = ticks * LIVE_INTERVAL;
    if (expected + seconds > MAX_SECONDS) throw new ApiError(409, 'The experiment reached its 12-hour simulation limit.');
    const checkpoint = this.repository.checkpoint(id, expected);
    const step = await this.engine.advance(run.definition, seconds, LIVE_INTERVAL, checkpoint);
    return { run: this.repository.append(id, expected, step), frames: step.frames };
  }

  async reproduce(operator: Operator, id: string) {
    const source = this.repository.get(id);
    if (source.engineVersion !== this.engine.version) throw new ApiError(409, 'Rebuild the recorded Java engine version before rerunning.');
    const initial = await this.engine.advance(source.definition, 0, 1);
    const steps = [initial];
    if (source.currentSecond > 0) {
      const interval = Math.max(LIVE_INTERVAL, Math.ceil(source.currentSecond / 120));
      steps.push(await this.engine.advance(source.definition, source.currentSecond, interval, initial.checkpoint));
    }
    const run = this.repository.create(operator.id, source.definition, this.engine.version, source.id, steps);
    return { run, definition: source.definition, frames: steps.flatMap(step => step.frames) };
  }

  async compare(operator: Operator, input: unknown, scenarioId: string, ids: string[], kind: 'controller' | 'route') {
    const base = parseDefinition(input);
    const seconds = base.profile?.seconds;
    if (!seconds) throw new ApiError(400, 'Benchmark requires a scenario and duration.');
    if (kind === 'route' && !base.devices.some(device => device.model?.kind === 'VACUUM' || device.type === 'robot_vacuum')) {
      throw new ApiError(400, 'Add a robot vacuum to the blueprint before comparing routes.');
    }
    const options = this.plugins.list();
    const variants = ids.map(id => {
      const option = options.find(entry => entry.id === id && entry.kind === kind);
      if (!option) throw new ApiError(400, 'Unknown benchmark algorithm ' + id);
      return option;
    });
    if (kind === 'controller' && !base.pipeline.stages.includes('algorithm')) {
      throw new ApiError(400, 'Enable the algorithm stage before comparing controllers.');
    }
    const results: BenchmarkResult[] = [];
    for (const algorithm of variants) {
      const definition = this.plugins.freeze({
        ...base, name: (base.name + ' / ' + algorithm.label).slice(0, 120),
        pipeline: { ...base.pipeline, [kind]: algorithm },
      });
      const first = await this.engine.advance(definition, 0, 1);
      const started = performance.now();
      const step = await this.engine.advance(definition, seconds, Math.ceil(seconds / 120), first.checkpoint);
      const avgExecTimeUs = (performance.now() - started) * 1000 / seconds;
      const run = this.repository.create(operator.id, definition, this.engine.version, null, [first, step]);
      results.push({
        algorithmId: algorithm.id, algorithmName: algorithm.label, scenarioId,
        runId: run.id, avgExecTimeUs, ...benchmarkMetrics(definition, [first.frames[0], ...step.frames]),
      });
    }
    return results;
  }
}

function benchmarkMetrics(definition: ExperimentDefinition, frames: EngineFrame[]) {
  const targets = new Map(definition.rooms.map(room => [room.id, room.targetTempC]));
  const last = frames.at(-1)!;
  const series = [];
  let priorSecond = 0;
  let priorError = 0;
  let degreeHours = 0;
  let crossings = 0;
  let lastOutside = 0;
  for (const frame of frames) {
    const errors = frame.rooms.map(room => room.temperatureC - targets.get(room.id)!);
    const error = errors.reduce((sum, value) => sum + value, 0) / errors.length;
    const violation = errors.reduce((sum, value) => sum + Math.max(0, Math.abs(value) - 1), 0) / errors.length;
    degreeHours += violation * (frame.second - priorSecond) / 3600;
    if (errors.some(value => Math.abs(value) > 1)) lastOutside = frame.second;
    if (Math.sign(error) * Math.sign(priorError) < 0) crossings += 1;
    priorSecond = frame.second;
    priorError = error;
    series.push({ minute: frame.second / 60, tempErrorC: error, powerKw: frame.totalPowerWatts / 1000 });
  }
  return {
    totalEnergyKwh: last.totalEnergyWh / 1000,
    comfortViolationDegHrs: degreeHours,
    peakDemandKw: Math.max(...series.map(point => point.powerKw)),
    settlingTimeMin: lastOutside / 60,
    oscillationIndex: crossings,
    series,
    vacuum: last.vacuum,
  };
}
