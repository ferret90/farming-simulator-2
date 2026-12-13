import { manifest } from './generated/manifest';
import { setups } from './generated';
import { Runtime, FRAME_MS } from './runtime/runtime';
import { loadCostumes } from './web/assets';
import { WebAudio } from './web/audio';
import { Renderer } from './web/renderer';
import { AskBox } from './web/ui';

const BASE = import.meta.env?.BASE_URL ?? './';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const KEY_NAMES: Record<string, string> = { ' ': 'space', ArrowUp: 'up arrow', ArrowDown: 'down arrow', ArrowLeft: 'left arrow', ArrowRight: 'right arrow', Enter: 'enter' };
const keyName = (e: KeyboardEvent) => KEY_NAMES[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase() : e.key);

async function boot() {
  const canvas = $<HTMLCanvasElement>('stage');
  const wrap = $('stage-wrap');
  const status = $('status');
  const startBtn = $<HTMLButtonElement>('start');

  const costumes = await loadCostumes(manifest, BASE, (d, t) => { status.textContent = `Loading… ${d}/${t}`; });
  const audio = new WebAudio(BASE);
  audio.preload(manifest.targets.flatMap((t) => t.sounds.map((s) => s.file)));
  const askBox = new AskBox(wrap);

  const rt = new Runtime(
    manifest,
    { now: () => performance.now(), audio, ask: (q, bubble, cb) => askBox.ask(q, bubble, cb) },
    (meta) => costumes.get(meta),
    setups,
  );
  const renderer = new Renderer(canvas, rt);
  (window as any).__fs2 = rt; // handy for debugging / automated tests

  // ---- input (mouse in Scratch stage coordinates)
  const toStage = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 480 - 240, y: 180 - ((e.clientY - r.top) / r.height) * 360 };
  };
  canvas.addEventListener('pointerdown', (e) => { const p = toStage(e); rt.pointerDown(p.x, p.y); });
  canvas.addEventListener('pointermove', (e) => { const p = toStage(e); rt.pointerMove(p.x, p.y); });
  window.addEventListener('pointerup', () => rt.pointerUp());
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault();
    rt.setKey(keyName(e), true);
  });
  window.addEventListener('keyup', (e) => rt.setKey(keyName(e), false));
  window.addEventListener('blur', () => rt.keys.clear());

  // ---- 30 fps logic, display-rate drawing
  let acc = 0;
  let last = performance.now();
  const frame = (now: number) => {
    acc = Math.min(acc + (now - last), FRAME_MS * 3);
    last = now;
    if (acc >= FRAME_MS) { acc -= FRAME_MS; rt.step(); }
    renderer.resize();
    renderer.draw();
    requestAnimationFrame(frame);
  };
  renderer.resize();
  renderer.draw();
  requestAnimationFrame((t) => { last = t; frame(t); });

  // ---- start: browsers only allow audio after a click, so "click to play" doubles as the green flag
  status.textContent = '';
  startBtn.disabled = false;
  const go = async () => {
    await audio.resume();
    $('overlay').style.display = 'none';
    rt.greenFlag();
  };
  startBtn.addEventListener('click', go);
  $('flag').addEventListener('click', () => { void audio.resume(); rt.greenFlag(); });
  $('stop').addEventListener('click', () => rt.stopAll());
  if (new URLSearchParams(location.search).get('autostart') === '1') void go();
}

boot().catch((e) => {
  console.error(e);
  $('status').textContent = `Failed to load: ${e?.message ?? e}`;
});
