import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { manifest } from '../src/generated/manifest';
import { setups } from '../src/generated';
import { Runtime, FRAME_MS } from '../src/runtime/runtime';
import { Costume } from '../src/runtime/target';
import type { CostumeMeta, Host } from '../src/runtime/types';

const root = path.resolve(import.meta.dirname, '..');
function svgSize(file: string) {
  const s = fs.readFileSync(path.join(root, 'public/assets', file), 'utf8');
  const tag = /<svg\b[^>]*>/.exec(s)![0];
  const w = /\swidth="([\d.]+)/.exec(tag), h = /\sheight="([\d.]+)/.exec(tag);
  const vb = /viewBox="[\d.\-]+[ ,]+[\d.\-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/.exec(tag);
  return { w: w ? +w[1] : +vb![1], h: h ? +h[1] : +vb![2] };
}

const require = createRequire('/opt/npm-tools/node_modules/');
const sharp = require('sharp');
const masks = new Map<string, { w: number; h: number; data: Buffer }>();
/** Rasterise every costume once so hit-testing behaves like the browser (transparent pixels don't count). */
async function loadMasks() {
  if (masks.size) return;
  const files = new Set(manifest.targets.flatMap((t) => t.costumes.map((c) => c.file)));
  await Promise.all([...files].map(async (f) => {
    const { w, h } = svgSize(f);
    const svg = fs.readFileSync(path.join(root, 'public/assets', f));
    try {
      const { data, info } = await sharp(svg, { density: 72 }).resize(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      masks.set(f, { w: info.width, h: info.height, data });
    } catch {
      masks.set(f, { w: 1, h: 1, data: Buffer.from([0, 0, 0, 0]) }); // empty/blank costume
    }
  }));
}

export async function makeRuntime() {
  await loadMasks();
  let clock = 0;
  const played: string[] = [];
  const asked: string[] = [];
  let pendingAnswer: ((t: string) => void) | null = null;
  const host: Host = {
    now: () => clock,
    audio: { play: (k, _f, _v, done) => { played.push(k); setTimeout(() => done?.(), 0); return () => {}; }, stopAll() {} },
    ask: (q, _b, cb) => { asked.push(q); pendingAnswer = cb; return () => { pendingAnswer = null; }; },
  };
  const rt = new Runtime(manifest, host, (m: CostumeMeta) => { const d = svgSize(m.file); const k = masks.get(m.file)!; return new Costume(m, d.w, d.h, null, (x, y) => { const px = Math.min(k.w - 1, Math.floor((x / d.w) * k.w)); const py = Math.min(k.h - 1, Math.floor((y / d.h) * k.h)); return k.data[(py * k.w + px) * 4 + 3] > 0; }); }, setups);
  return {
    rt, played, asked,
    answer: (t: string) => pendingAnswer?.(t),
    frames(n: number) { for (let i = 0; i < n; i++) { clock += FRAME_MS; rt.step(); } },
    seconds(s: number) { this.frames(Math.ceil((s * 1000) / FRAME_MS)); },
    click(name: string) { const t = rt.byName.get(name)!; rt.startHats('click', undefined, t); },
    visible: () => rt.order.filter((t) => t.visible).map((t) => t.name),
  };
}
