
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
// Java motoru ayri proje (smarthome-engine). Konum: STUDIO_ENGINE_DIR, varsayilan kardes klasor.
export const motor = resolve(process.env.STUDIO_ENGINE_DIR || join(root, '..', 'smarthome-engine'));
if (!existsSync(join(motor, 'src', 'main', 'java'))) {
  throw new Error('smarthome-engine bulunamadi: ' + motor + '. Klasoru bu projenin yanina koyun veya STUDIO_ENGINE_DIR ayarlayin.');
}
export const classes = join(motor, 'build', 'web', 'classes');
export const shader = join(motor, 'build', 'shaders', 'house.comp.spv');
export const classpath = [classes, join(motor, 'lib', '*')].join(delimiter);

export function javaTool(name) {
  const home = process.env.STUDIO_JAVA_HOME || process.env.JAVA_HOME;
  return home ? join(home, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
}

export function filesUnder(directory, extension) {
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .flatMap(entry => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? filesUnder(path, extension) : entry.name.endsWith(extension) ? [path] : [];
    });
}

export function execute(command, args, options = {}) {
  const output = spawnSync(command, args, { cwd: motor, stdio: 'inherit', ...options });
  if (output.error) throw output.error;
  if (output.status !== 0) {
    if (output.stdout) process.stdout.write(output.stdout);
    if (output.stderr) process.stderr.write(output.stderr);
    throw new Error(command + ' exited with ' + (output.status ?? output.signal));
  }
  return output;
}

export function sdkTool(name) {
  const sdk = process.env.VULKAN_SDK;
  if (!sdk) return name;
  return resolve(sdk, process.platform === 'win32' ? 'Bin' : 'bin',
    process.platform === 'win32' ? name + '.exe' : name);
}
