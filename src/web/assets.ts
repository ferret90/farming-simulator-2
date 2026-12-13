import type { CostumeMeta, Manifest } from '../runtime/types';
import { Costume } from '../runtime/target';
import { loadFonts, prepareSvg } from './fonts';

export interface LoadedCostumes { get(meta: CostumeMeta): Costume }

/** Fetches and decodes every costume up front (the game has ~240 small SVGs). */
export async function loadCostumes(
  manifest: Manifest,
  base: string,
  onProgress?: (done: number, total: number) => void,
): Promise<LoadedCostumes> {
  const fonts = await loadFonts(base);
  const files = new Map<string, CostumeMeta>();
  for (const t of manifest.targets) for (const c of t.costumes) files.set(c.file, c);
  const loaded = new Map<string, Costume>();
  let done = 0;
  const jobs = [...files.keys()].map(async (file) => {
    const meta = files.get(file)!;
    const res = await fetch(`${base}assets/${file}`);
    const text = await res.text();
    // Scratch allows completely empty (0x0) costumes - used as "blank" frames
    if (/<svg\b[^>]*\swidth="0"[^>]*\sheight="0"/.test(text)) {
      loaded.set(file, new Costume(meta, 0, 0, null, () => false));
      onProgress?.(++done, files.size);
      return;
    }
    const url = URL.createObjectURL(new Blob([prepareSvg(text, fonts)], { type: 'image/svg+xml' }));
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (e) {
      console.warn('[assets] could not decode', file, e);
      loaded.set(file, new Costume(meta, 0, 0, null, () => false));
      onProgress?.(++done, files.size);
      return;
    }
    const w = img.naturalWidth || 1;
    const h = img.naturalHeight || 1;
    let mask: Uint8ClampedArray | null = null;
    const alpha = (x: number, y: number) => {
      if (!mask) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, w, h);
        mask = g.getImageData(0, 0, w, h).data;
      }
      return mask[(y * w + x) * 4 + 3] > 0;
    };
    loaded.set(file, new Costume(meta, w, h, img, alpha));
    onProgress?.(++done, files.size);
  });
  await Promise.all(jobs);
  return {
    // costumes are shared between sprites that reuse the same file, so each sprite gets its own wrapper
    get: (meta) => {
      const c = loaded.get(meta.file)!;
      return new Costume(meta, c.width, c.height, c.image, (x, y) => c.hit(x, y));
    },
  };
}
