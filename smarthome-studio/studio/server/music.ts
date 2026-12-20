
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { extname } from 'node:path';

export async function scanTracks(directory: string) {
  const items = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return items.filter(item => item.isFile() && ['.wav', '.waw'].includes(extname(item.name).toLowerCase()))
    .map(item => ({
      id: createHash('sha256').update(item.name).digest('hex'),
      name: item.name,
    })).sort((a, b) => a.name.localeCompare(b.name));
}
