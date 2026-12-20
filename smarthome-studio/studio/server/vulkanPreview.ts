
import { spawn } from 'node:child_process';
import { delimiter, join } from 'node:path';
import { ApiError } from './errors';

export class VulkanPreview {
  private running = false;

  constructor(private readonly motor: string) {}

  async render(snapshot: unknown, room: string) {
    if (this.running) throw new ApiError(503, 'The native Vulkan renderer is busy.');
    this.running = true;
    try { return await this.execute(snapshot, room); }
    finally { this.running = false; }
  }

  private execute(snapshot: unknown, room: string): Promise<Buffer> {
    const javaHome = process.env.STUDIO_JAVA_HOME || process.env.JAVA_HOME;
    const java = javaHome ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
    const cp = [join(this.motor, 'build', 'web', 'classes'), join(this.motor, 'lib', '*')].join(delimiter);
    const shader = join(this.motor, 'build', 'shaders', 'room.comp.spv');
    const sdk = process.env.VULKAN_SDK;
    const env = {
      ...process.env,
      ...(!process.env.VK_LAYER_PATH && sdk ? { VK_LAYER_PATH: join(sdk, process.platform === 'win32' ? 'Bin' : 'bin') } : {}),
    };
    const worker = spawn(java, ['-Xmx256m', '--enable-native-access=ALL-UNNAMED', '-Djava.awt.headless=true',
      '-Dsmarthome.validation=true', '-Dorg.lwjgl.system.stackSize=512', '-Dsmarthome.shader=' + shader,
      '-cp', cp, 'smarthome.render.GpuPreview', room], { windowsHide: true, env });
    return new Promise((accept, reject) => {
      const parts: Buffer[] = [];
      let size = 0;
      const timeout = setTimeout(() => {
        worker.kill();
        reject(new ApiError(504, 'Native Vulkan rendering timed out.'));
      }, 20_000);
      worker.stdout.on('data', (part: Buffer) => {
        size += part.length;
        if (size <= 2_000_000) parts.push(part);
        else worker.kill();
      });
      worker.stderr.on('data', (part: Buffer) => process.stderr.write(part));
      worker.on('error', () => {
        clearTimeout(timeout);
        reject(new ApiError(503, 'Native Vulkan renderer could not start.'));
      });
      worker.on('close', code => {
        clearTimeout(timeout);
        const bytes = Buffer.concat(parts);
        if (code !== 0 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
          reject(new ApiError(502, 'Native Vulkan rendering failed. See the server log.'));
        } else {
          accept(bytes);
        }
      });
      worker.stdin.on('error', () => {});
      worker.stdin.end(JSON.stringify(snapshot));
    });
  }
}
