// Scratch costumes use Scratch's own fonts. An SVG drawn through <img> cannot see page fonts, so the
// font data is inlined into every SVG that uses it. Drop the font files into public/fonts/ as
// "<Name>.woff2" (or .woff/.ttf/.otf): Sans Serif, Serif, Handwriting, Marker, Curly, Pixel, Scratch.
// Missing fonts fall back to the system fonts listed below.
export const FONT_NAMES = ['Sans Serif', 'Serif', 'Handwriting', 'Marker', 'Curly', 'Pixel', 'Scratch'];

const FALLBACK: Record<string, string> = {
  'Sans Serif': 'Helvetica, Arial, sans-serif',
  Serif: "'Times New Roman', Times, serif",
  Handwriting: "'Comic Sans MS', 'Segoe Print', cursive",
  Marker: "Impact, 'Arial Black', fantasy",
  Curly: "'Brush Script MT', cursive",
  Pixel: "'Courier New', monospace",
  Scratch: 'Helvetica, Arial, sans-serif',
};
const MIME: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };

export type FontFaces = Record<string, string>; // name -> data: URI

export async function loadFonts(base: string): Promise<FontFaces> {
  const found: FontFaces = {};
  await Promise.all(
    FONT_NAMES.map(async (name) => {
      for (const ext of Object.keys(MIME)) {
        try {
          const res = await fetch(`${base}fonts/${encodeURIComponent(name)}.${ext}`);
          const type = res.headers.get('content-type') ?? '';
          if (!res.ok || type.includes('text/html')) continue; // dev servers answer 404s with index.html
          const bytes = new Uint8Array(await res.arrayBuffer());
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          found[name] = `data:${MIME[ext]};base64,${btoa(bin)}`;
          return;
        } catch { /* try next extension */ }
      }
    }),
  );
  const missing = FONT_NAMES.filter((n) => !found[n]);
  if (missing.length) console.warn('[fonts] not found in public/fonts, using fallbacks:', missing.join(', '));
  return found;
}

/** Make an SVG self-contained: intrinsic size, fonts, fallbacks. */
export function prepareSvg(svg: string, fonts: FontFaces): string {
  // give the root element a width/height if it only has a viewBox
  svg = svg.replace(/<svg\b([^>]*)>/, (m, attrs: string) => {
    if (/\swidth=/.test(attrs) && /\sheight=/.test(attrs)) return m;
    const vb = /viewBox="([\d.\-eE+]+)[ ,]+([\d.\-eE+]+)[ ,]+([\d.\-eE+]+)[ ,]+([\d.\-eE+]+)"/.exec(attrs);
    return vb ? `<svg width="${vb[3]}" height="${vb[4]}"${attrs}>` : m;
  });
  const used: string[] = [];
  svg = svg.replace(/font-family="([^"]*)"/g, (m, fam: string) => {
    const name = FONT_NAMES.find((n) => n === fam.trim());
    if (!name) return m;
    used.push(name);
    return `font-family="${fonts[name] ? `'${name}'` : FALLBACK[name]}"`;
  });
  const faces = [...new Set(used)]
    .filter((n) => fonts[n])
    .map((n) => `@font-face{font-family:'${n}';src:url(${fonts[n]});}`)
    .join('');
  if (faces) svg = svg.replace(/<svg\b[^>]*>/, (m) => `${m}<defs><style>${faces}</style></defs>`);
  return svg;
}
