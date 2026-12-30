
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { extname } from 'node:path';

/** Formats the browser can decode, with the content type each is served as. */
export const AUDIO_TYPES: Record<string, string> = {
  '.wav': 'audio/wav', '.waw': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4', '.flac': 'audio/flac',
};

export async function scanTracks(directory: string) {
  const items = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return items.filter(item => item.isFile() && Object.keys(AUDIO_TYPES).includes(extname(item.name).toLowerCase()))
    .map(item => ({
      id: createHash('sha256').update(item.name).digest('hex'),
      name: item.name,
    })).sort((a, b) => a.name.localeCompare(b.name));
}
