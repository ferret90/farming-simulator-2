import type { CostumeMeta, HatSpec, ScriptFn, TargetMeta } from './types';
import type { Runtime } from './runtime';
import { num, str } from './ops';

/** One costume: its picture (browser only), size in Scratch units, and an alpha lookup for hit-testing. */
export class Costume {
  constructor(
    public meta: CostumeMeta,
    public width: number,
    public height: number,
    public image: CanvasImageSource | null = null,
    private alpha: ((x: number, y: number) => boolean) | null = null,
  ) {}
  get name() { return this.meta.name; }
  hit(lx: number, ly: number): boolean {
    if (lx < 0 || ly < 0 || lx >= this.width || ly >= this.height) return false;
    return this.alpha ? this.alpha(Math.floor(lx), Math.floor(ly)) : true;
  }
}

export interface Bubble { text: string; kind: 'say' | 'think' }
export interface Effects { ghost: number; color: number; brightness: number; pixelate: number; [k: string]: number }
interface Script { spec: HatSpec; fn: ScriptFn }

const FENCE = 15;

export class Target {
  readonly id: string;
  readonly name: string;
  readonly isStage: boolean;
  x: number;
  y: number;
  size: number;
  direction: number;
  visible: boolean;
  draggable: boolean;
  costumeIndex: number;
  volume: number;
  effects: Effects = { ghost: 0, color: 0, brightness: 0, pixelate: 0 };
  bubble: Bubble | null = null;
  scripts: Script[] = [];
  private playing = new Map<string, { stop: () => void; ended: boolean }>();

  constructor(public rt: Runtime, public meta: TargetMeta, public costumes: Costume[]) {
    this.id = meta.id;
    this.name = meta.name;
    this.isStage = meta.isStage;
    this.x = meta.x;
    this.y = meta.y;
    this.size = meta.size;
    this.direction = meta.direction;
    this.visible = meta.visible;
    this.draggable = meta.draggable;
    this.costumeIndex = meta.currentCostume;
    this.volume = meta.volume;
  }

  get costume(): Costume { return this.costumes[this.costumeIndex]; }

  on(spec: HatSpec, fn: ScriptFn): void { this.scripts.push({ spec, fn }); }

  // ------------------------------------------------------------------ looks
  show() { this.visible = true; this.rt.requestRedraw(); }
  hide() { this.visible = false; this.rt.requestRedraw(); }
  say(message: unknown, kind: 'say' | 'think' = 'say') {
    let text = typeof message === 'number' ? String(Math.round(message * 1e6) / 1e6) : str(message);
    this.bubble = text === '' ? null : { text, kind };
    this.rt.requestRedraw();
  }
  *sayFor(message: unknown, secs: unknown): Generator<string | void, void, void> {
    this.say(message);
    yield* this.rt.wait(num(secs));
    this.say('');
  }
  setCostume(i: number) {
    const n = this.costumes.length;
    i = Math.floor(i);
    this.costumeIndex = ((i % n) + n) % n;
    this.rt.requestRedraw();
  }
  switchCostume(arg: unknown) {
    if (typeof arg === 'number') return this.setCostume(arg - 1);
    const name = str(arg);
    const byName = this.costumes.findIndex((c) => c.name === name);
    if (byName !== -1) return this.setCostume(byName);
    if (name === 'next costume') return this.setCostume(this.costumeIndex + 1);
    if (name === 'previous costume') return this.setCostume(this.costumeIndex - 1);
    if (!(Number.isNaN(Number(name)) || /^\s*$/.test(name))) this.setCostume(Number(name) - 1);
  }
  nextCostume() { this.setCostume(this.costumeIndex + 1); }
  costumeNumberName(which: string): string | number {
    return which === 'number' ? this.costumeIndex + 1 : this.costume.name;
  }
  setEffect(effect: string, value: unknown) {
    this.effects[effect.toLowerCase()] = num(value);
    this.rt.requestRedraw();
  }
  changeEffect(effect: string, delta: unknown) {
    const k = effect.toLowerCase();
    this.effects[k] = (this.effects[k] ?? 0) + num(delta);
    this.rt.requestRedraw();
  }
  clearEffects() { for (const k of Object.keys(this.effects)) this.effects[k] = 0; this.rt.requestRedraw(); }

  // ------------------------------------------------------------------ motion
  /** Bounds in stage coordinates (y up). */
  bounds() {
    const c = this.costume;
    const s = this.size / 100;
    const left = this.x - c.meta.rcx * s;
    const top = this.y + c.meta.rcy * s;
    return { left, right: left + c.width * s, top, bottom: top - c.height * s, width: c.width * s, height: c.height * s };
  }
  /** Scratch keeps sprites from leaving the stage completely ("fencing"). */
  setXY(x: number, y: number) {
    if (!this.isStage) {
      const b = this.bounds();
      const dx = x - this.x;
      const dy = y - this.y;
      const inset = Math.floor(Math.min(b.width, b.height) / 2);
      const sx = 240 - Math.min(FENCE, inset);
      if (b.right + dx < -sx) x = Math.ceil(this.x - (sx + b.right));
      else if (b.left + dx > sx) x = Math.floor(this.x + (sx - b.left));
      const sy = 180 - Math.min(FENCE, inset);
      if (b.top + dy < -sy) y = Math.ceil(this.y - (sy + b.top));
      else if (b.bottom + dy > sy) y = Math.floor(this.y + (sy - b.bottom));
    }
    this.x = x;
    this.y = y;
    this.rt.requestRedraw();
  }
  *glideTo(secs: number, x: number, y: number): Generator<string | void, void, void> {
    if (secs <= 0) { this.setXY(x, y); return; }
    const sx = this.x;
    const sy = this.y;
    const t0 = this.rt.host.now();
    this.rt.requestRedraw();
    yield 'g';
    for (;;) {
      const f = (this.rt.host.now() - t0) / (secs * 1000);
      if (f >= 1) { this.setXY(x, y); return; }
      this.setXY(sx + (x - sx) * f, sy + (y - sy) * f);
      yield 'g';
    }
  }

  // ------------------------------------------------------------------ hit testing
  pointInside(px: number, py: number): boolean {
    if (this.isStage) return false;
    const c = this.costume;
    const s = this.size / 100;
    const lx = (px - this.x) / s + c.meta.rcx;
    const ly = (this.y - py) / s + c.meta.rcy;
    return c.hit(lx, ly);
  }
  touchingTarget(other: Target): boolean {
    if (!this.visible || !other.visible) return false;
    const a = this.bounds();
    const b = other.bounds();
    const l = Math.max(a.left, b.left), r = Math.min(a.right, b.right);
    const bt = Math.max(a.bottom, b.bottom), tp = Math.min(a.top, b.top);
    if (l >= r || bt >= tp) return false;
    for (let gx = Math.floor(l); gx <= r; gx++)
      for (let gy = Math.floor(bt); gy <= tp; gy++)
        if (this.pointInside(gx + 0.5, gy + 0.5) && other.pointInside(gx + 0.5, gy + 0.5)) return true;
    return false;
  }
  touchingEdge(): boolean {
    const b = this.bounds();
    return b.left < -240 || b.right > 240 || b.bottom < -180 || b.top > 180;
  }

  // ------------------------------------------------------------------ sound
  private soundMeta(arg: unknown) {
    const list = this.meta.sounds;
    if (typeof arg === 'number') return list[((Math.round(arg) - 1) % list.length + list.length) % list.length];
    return list.find((s) => s.name === str(arg)) ?? (Number.isNaN(Number(arg)) ? undefined : list[(Number(arg) - 1) % list.length]);
  }
  private startSound(arg: unknown) {
    const meta = this.soundMeta(arg);
    if (!meta) return null;
    const key = `${this.id}/${meta.name}`;
    this.playing.get(key)?.stop();
    const entry = { ended: false, stop: () => {} };
    entry.stop = this.rt.host.audio.play(key, meta.file, this.volume / 100, () => { entry.ended = true; });
    this.playing.set(key, entry);
    return entry;
  }
  playSound(arg: unknown) { this.startSound(arg); }
  *playSoundUntilDone(arg: unknown): Generator<string | void, void, void> {
    const e = this.startSound(arg);
    if (!e) return;
    while (!e.ended) yield 'w';
  }
  setVolume(v: number) { this.volume = Math.max(0, Math.min(100, v)); }
}
