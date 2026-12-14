
import { writeFileSync } from 'node:fs';

const rate = 16_000;
const samples = Math.round(rate * .45);
const wave = Buffer.alloc(44 + samples * 2);
wave.write('RIFF', 0);
wave.writeUInt32LE(wave.length - 8, 4);
wave.write('WAVEfmt ', 8);
wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20);
wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(rate, 24);
wave.writeUInt32LE(rate * 2, 28);
wave.writeUInt16LE(2, 32);
wave.writeUInt16LE(16, 34);
wave.write('data', 36);
wave.writeUInt32LE(samples * 2, 40);
for (let sample = 0; sample < samples; sample++) {
  const time = sample / rate;
  const envelope = Math.min(time * 100, 1) * Math.pow(1 - sample / samples, 2);
  const tone = Math.sin(2 * Math.PI * 523.25 * time) + .3 * Math.sin(2 * Math.PI * 783.99 * time);
  wave.writeInt16LE(Math.round(2600 * envelope * tone), 44 + sample * 2);
}
writeFileSync(new URL('../virtual%20musics/studio-chime.wav', import.meta.url), wave);
