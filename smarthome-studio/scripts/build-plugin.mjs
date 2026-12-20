
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { classes, execute, filesUnder, javaTool, root } from './java-tools.mjs';

const source = resolve(process.argv[2] ?? join(root, 'examples', 'vacuum-route'));
const jar = resolve(process.argv[3] ?? join(root, 'data', 'plugins', 'wall-sweep.jar'));
const output = join(root, '.cache', 'plugin-classes', randomUUID());
mkdirSync(output, { recursive: true });
mkdirSync(dirname(jar), { recursive: true });
execute(javaTool('javac'), ['--release', '21', '-encoding', 'UTF-8', '-Werror',
  '-cp', classes, '-d', output, ...filesUnder(join(source, 'src'), '.java')]);
const artifact = execute(javaTool('jar'), ['--create', '-C', output, '.', '-C', join(source, 'resources'), '.'], {
  stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 20 * 1024 * 1024,
});
writeFileSync(jar, artifact.stdout);
console.log(jar);
