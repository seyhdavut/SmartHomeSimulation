
import { createHash } from 'node:crypto';
import { copyFileSync, constants, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { root } from './java-tools.mjs';

const [file, kind, id, provider, label] = process.argv.slice(2);
if (!file?.toLowerCase().endsWith('.jar') || !['controller', 'route'].includes(kind) ||
    !/^[\w.-]{1,100}$/.test(id ?? '') || !/^[\w.$]{1,160}$/.test(provider ?? '') ||
    !label?.trim() || label.length > 100) {
  throw new Error('Usage: node scripts/install-plugin.mjs <trusted.jar> <controller|route> <id> <provider.class> "<label>"');
}
const jar = resolve(file);
const bytes = statSync(jar).size;
if (bytes < 4 || bytes > 20 * 1024 * 1024) throw new Error('Expected a JAR smaller than 20 MiB.');
const data = resolve(process.env.STUDIO_DATA_DIR || join(root, 'data'));
const artifacts = join(data, 'artifacts');
const plugins = join(data, 'plugins');
mkdirSync(artifacts, { recursive: true });
mkdirSync(plugins, { recursive: true });
const source = readFileSync(jar);
if (source.subarray(0, 2).toString() !== 'PK') throw new Error('The file is not a JAR archive.');
const sha256 = createHash('sha256').update(source).digest('hex');
const artifact = join(artifacts, sha256 + '.jar');
try {
  copyFileSync(jar, artifact, constants.COPYFILE_EXCL);
} catch (error) {
  if (error.code !== 'EEXIST' || createHash('sha256').update(readFileSync(artifact)).digest('hex') !== sha256) throw error;
}
const manifest = { id, kind, label, parameters: {}, artifact: { sha256, provider } };
const pending = join(plugins, randomUUID() + '.tmp');
writeFileSync(pending, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
renameSync(pending, join(plugins, kind + '-' + id + '.json'));
console.log('Installed ' + kind + ' ' + id + ' (' + sha256 + ')');
