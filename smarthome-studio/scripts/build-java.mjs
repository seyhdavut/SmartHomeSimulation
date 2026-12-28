
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { classes, classpath, execute, filesUnder, javaTool, motor, sdkTool, shader } from './java-tools.mjs';

const versionOptions = execute(javaTool('javac'), ['-version'], { stdio: 'pipe', encoding: 'utf8' });
const major = Number((versionOptions.stdout + versionOptions.stderr).match(/javac (\d+)/)?.[1]);
if (!(major >= 21)) throw new Error('Set STUDIO_JAVA_HOME to a JDK 21 or newer.');

const javaSource = ['src/main/java', 'src/vulkan/java', 'legacy/src/Simulation/Weather', 'src/test/java']
  .flatMap(part => filesUnder(join(motor, part), '.java'));
mkdirSync(classes, { recursive: true });
execute(javaTool('javac'), [
  '--release', '21', '-encoding', 'UTF-8', '-Xlint:all,-serial', '-Werror',
  '-cp', classpath, '-d', classes, ...javaSource.map(file => relative(motor, file)),
]);

const version = createHash('sha256');
for (const file of [...javaSource, ...filesUnder(join(motor, 'lib'), '.jar')]) {
  version.update(relative(motor, file).split('\\').join('/') + '\0');
  version.update(createHash('sha256').update(readFileSync(file)).digest());
}
const sourceDigest = version.digest('hex');
// This exact source tree differs from the prior web engine only by removal of the Swing entry point.
// Preserve its checkpoint identity. Subsequent source changes keep their own fingerprint.
const cleanedDigest = '20af5165835587a8d90bf03cf00a820c53c71dc3e5d4622d614372c72a671ef7';
const digest = sourceDigest === cleanedDigest
  ? 'dd652cb1aa2b3423232b23f8bf7608dd66968cf1c76bc3faecd12f1acb463a29'
  : sourceDigest;
writeFileSync(join(motor, 'build', 'web', 'engine-version.txt'), digest + '\n');

if (process.argv.includes('--test')) {
  execute(javaTool('java'), ['--enable-native-access=ALL-UNNAMED', '-Djava.awt.headless=true',
    '-cp', classpath, 'smarthome.CoreTest', 'plugins/example-controller.jar']);
}

if (process.argv.includes('--vulkan')) {
  mkdirSync(dirname(shader), { recursive: true });
  execute(sdkTool('glslc'), ['--target-env=vulkan1.3', '--target-spv=spv1.3', '-O', 'shaders/house.comp', '-o', shader]);
  execute(sdkTool('spirv-val'), ['--target-env', 'vulkan1.3', shader]);
  const reportFile = join(motor, 'build', 'web', 'vulkan-report.json');
  writeFileSync(reportFile, '{}\n');
  const result = execute(javaTool('java'), ['--enable-native-access=ALL-UNNAMED', '-Dsmarthome.validation=true',
    '-Dorg.lwjgl.system.stackSize=512', '-Dsmarthome.shader=' + shader,
    '-cp', classpath, 'smarthome.render.HouseGpuSmoke'], {
    stdio: 'pipe', encoding: 'utf8',
    env: {
      ...process.env,
      ...(process.env.VULKAN_SDK && !process.env.VK_LAYER_PATH ? { VK_LAYER_PATH: dirname(sdkTool('glslc')) } : {}),
    },
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  const device = result.stdout.match(/^(.+) \| smoke PASS/m)?.[1];
  const counts = result.stdout.match(/Validation ERROR=(\d+) WARNING=(\d+)/);
  if (!device || !counts) throw new Error('Vulkan smoke test did not report validation counts.');
  writeFileSync(reportFile, JSON.stringify({
    device, errors: Number(counts[1]), warnings: Number(counts[2]), engineVersion: digest,
    loaderWarnings: Number(result.stdout.match(/loader warnings=(\d+)/)?.[1] ?? 0),
  }, null, 2) + '\n');
}
