#!/usr/bin/env node
/**
 * assets/videos/*.mp4  ->  static/media/seq/<id>/{d,m}/0000.webp  +  src/generated/media.json
 *
 *   d/  landscape screens, every frame, 1280x720
 *   m/  portrait screens, every 2nd frame, 720 high, cropped to `ratio` around `focal`
 *
 *   npm run media                 every sequence whose video exists
 *   npm run media -- hero drive   only these
 *
 * Needs ffmpeg on PATH. The output ships with the site, so hosting never needs ffmpeg.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'static/media/seq');
const manifestPath = join(root, 'src/generated/media.json');

// first/last = source frames to keep (inclusive); focal = horizontal centre of the portrait crop (0-1)
// ratio = width / height of the portrait crop: just wide enough to keep the whole car in view
const SEQUENCES = [
  { id: 'hero', focal: 0.47, ratio: 4 / 3 },
  // the camera reaches the rear at frame 140 and then swings back, so the clip stops there
  { id: 'orbit', focal: 0.5, ratio: 16 / 9, last: 140 },
  { id: 'detail', focal: 0.5, ratio: 1 },
  // nothing moves before frame 20 or after frame 170
  { id: 'exploded', focal: 0.47, ratio: 4 / 3, first: 20, last: 170 },
  { id: 'drive', focal: 0.5, ratio: 4 / 3 },
];

const only = process.argv.slice(2);

const ff = (args) => new Promise((ok, fail) => {
  const p = spawn('ffmpeg', ['-v', 'error', '-y', '-threads', '2', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
  p.on('error', fail);
  p.on('close', (code) => (code === 0 ? ok() : fail(new Error('ffmpeg failed: ' + args.join(' ')))));
});

const files = (d) => readdirSync(d).filter((f) => f.endsWith('.webp'));
const mb = (d) => (files(d).reduce((s, f) => s + statSync(join(d, f)).size, 0) / 1e6).toFixed(1) + ' MB';

const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { sequences: {} };

for (const s of SEQUENCES) {
  const src = join(root, 'assets/videos', s.id + '.mp4');
  if (only.length && !only.includes(s.id)) continue;
  if (!existsSync(src)) { console.log(`${s.id.padEnd(9)} no video, skipped`); delete manifest.sequences[s.id]; continue; }

  const d = join(OUT, s.id, 'd');
  const m = join(OUT, s.id, 'm');
  for (const dir of [d, m]) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); }

  const first = s.first ?? 0;
  const keep = `between(n\\,${first}\\,${s.last ?? 99999})`;
  const enc = ['-fps_mode', 'passthrough', '-c:v', 'libwebp', '-compression_level', '4', '-start_number', '0'];
  const mw = Math.round((720 * s.ratio) / 2) * 2;
  const mx = Math.round(Math.min(Math.max(s.focal * 1280 - mw / 2, 0), 1280 - mw));

  await Promise.all([
    ff(['-i', src, '-an', '-vf', `select=${keep},scale=1280:720:flags=lanczos`, ...enc, '-quality', '74', join(d, '%04d.webp')]),
    ff(['-i', src, '-an', '-vf', `select=${keep}*not(mod(n-${first}\\,2)),scale=1280:720:flags=lanczos,crop=${mw}:720:${mx}:0`, ...enc, '-quality', '70', join(m, '%04d.webp')]),
  ]);

  manifest.sequences[s.id] = {
    path: `/media/seq/${s.id}`,
    d: { count: files(d).length, w: 1280, h: 720 },
    m: { count: files(m).length, w: mw, h: 720 },
  };
  console.log(`${s.id.padEnd(9)} landscape ${files(d).length} frames ${mb(d)}, portrait ${files(m).length} frames ${mb(m)}`);
}

mkdirSync(dirname(manifestPath), { recursive: true });
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
