
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import type { EngineFrame, ExperimentDefinition } from '../src/domain/experiment';
import { ApiError } from './errors';

export interface EngineStep {
  checkpoint: unknown;
  frames: EngineFrame[];
}

interface WorkerResult {
  id: string;
  error?: string;
  engine?: string;
  result?: EngineStep;
}

interface Pending {
  id: string;
  timer: ReturnType<typeof setTimeout>;
  accept: (response: WorkerResult) => void;
  reject: (error: Error) => void;
}

export interface SimulationEngine {
  version: string;
  health(): Promise<string>;
  advance(definition: ExperimentDefinition, seconds: number, interval: number, checkpoint?: unknown): Promise<EngineStep>;
  patch(previous: ExperimentDefinition, definition: ExperimentDefinition, checkpoint: unknown): Promise<EngineStep>;
}

export class JavaEngine implements SimulationEngine {
  private process: ChildProcessWithoutNullStreams | undefined;
  private pending: Pending | undefined;
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  readonly version: string;

  constructor(private readonly motor: string, private readonly artifacts: string) {
    const file = join(motor, 'build', 'web', 'engine-version.txt');
    this.version = existsSync(file) ? readFileSync(file, 'utf8').trim() : 'unbuilt';
  }

  async health() {
    const response = await this.call({ operation: 'health' });
    if (!response.engine) throw new ApiError(503, 'The Java worker returned an invalid health response.');
    return response.engine;
  }

  async advance(definition: ExperimentDefinition, seconds: number, interval: number, checkpoint?: unknown) {
    const response = await this.call({ operation: 'step', definition, seconds, interval, checkpoint });
    if (!response.result?.frames.length) throw new ApiError(502, 'The Java worker returned an empty frame.');
    return response.result;
  }

  async patch(previous: ExperimentDefinition, definition: ExperimentDefinition, checkpoint: unknown) {
    const response = await this.call({ operation: 'patch', previous, definition, checkpoint });
    if (!response.result?.frames.length) throw new ApiError(502, 'The Java worker returned an empty frame.');
    return response.result;
  }

  close() {
    this.process?.kill();
  }

  private call(input: { operation: string } & Record<string, unknown>) {
    if (this.waiting >= 16) throw new ApiError(503, 'The Java simulation queue is full.');
    this.waiting += 1;
    const task = this.queue.then(() => this.send(input)).finally(() => { this.waiting -= 1; });
    this.queue = task.then(() => undefined, () => undefined);
    return task;
  }

  private start() {
    if (this.version === 'unbuilt') throw new ApiError(503, 'Build the Java engine first: node scripts/build-java.mjs');
    const javaHome = process.env.STUDIO_JAVA_HOME || process.env.JAVA_HOME;
    const java = javaHome ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
    const cp = [join(this.motor, 'build', 'web', 'classes'), join(this.motor, 'lib', '*')].join(delimiter);
    const worker = spawn(java, ['-Xmx512m', '-Djava.awt.headless=true', '-cp', cp,
      'smarthome.web.StudioWorker', this.artifacts], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.process = worker;
    worker.stderr.setEncoding('utf8').on('data', (message: string) => {
      process.stderr.write('[Java] ' + message);
    });
    const fail = () => this.disconnect(worker, new ApiError(503, 'Java worker exited. Check the JDK and server log.'));
    worker.on('error', fail).on('exit', fail);
    worker.stdin.on('error', fail);
    createInterface({ input: worker.stdout }).on('line', line => {
      if (this.process !== worker) return;
      try {
        const response = JSON.parse(line) as WorkerResult;
        if (!this.pending || response.id !== this.pending.id) throw new Error('Unexpected worker response');
        const pending = this.takePending()!;
        if (response.error) pending.reject(new ApiError(422, response.error));
        else pending.accept(response);
      } catch {
        this.disconnect(worker, new ApiError(502, 'Invalid response from the Java worker.'));
      }
    });
    return worker;
  }

  private takePending() {
    const pending = this.pending;
    this.pending = undefined;
    if (pending) clearTimeout(pending.timer);
    return pending;
  }

  private disconnect(worker: ChildProcessWithoutNullStreams, error: Error) {
    if (this.process !== worker) return;
    this.process = undefined;
    this.takePending()?.reject(error);
    worker.kill();
  }

  private send(input: Record<string, unknown>): Promise<WorkerResult> {
    const worker = this.process ?? this.start();
    const id = randomUUID();
    const message = JSON.stringify({ ...input, id });
    return new Promise((accept, reject) => {
      const timer = setTimeout(() => {
        this.disconnect(worker, new ApiError(504, 'Java simulation timed out.'));
      }, 100_000);
      this.pending = { id, timer, accept, reject };
      worker.stdin.write(message + '\n');
    });
  }
}
