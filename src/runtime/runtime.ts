import type { CostumeMeta, Host, Manifest, HatSpec, Thread } from './types';
import { Costume, Target } from './target';
import { bool, num, str } from './ops';

export const FRAME_MS = 1000 / 30;
const WORK_TIME = FRAME_MS * 0.75;

type SetupMap = Record<string, (rt: Runtime, t: Target) => void>;
interface AskEntry { t: Target; q: string; answered: boolean }

export class Runtime {
  vars: Record<string, any>;
  lists: Record<string, any[]>;
  targets: Target[] = [];
  /** draw order, back -> front. index 0 is always the stage */
  order: Target[] = [];
  stage!: Target;
  threads: Thread[] = [];
  answer = '';
  /** Scratch username. The original used the logged-in Scratch account; the real login system will set this. */
  username = '';
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  keys = new Set<string>();
  monitorVisible = new Map<string, boolean>();
  listVisible = new Map<string, boolean>();
  redrawRequested = false;
  private startedAt: number;
  private askQueue: AskEntry[] = [];
  private askActive: AskEntry | null = null;
  private cancelAsk: (() => void) | null = null;
  readonly byName = new Map<string, Target>();

  constructor(
    public manifest: Manifest,
    public host: Host,
    makeCostume: (meta: CostumeMeta) => Costume,
    setups: SetupMap,
  ) {
    this.vars = structuredClone(manifest.variables);
    this.lists = structuredClone(manifest.lists);
    this.startedAt = host.now();
    for (const m of manifest.monitors) this.monitorVisible.set(m.name, m.visible);
    for (const meta of manifest.targets) {
      const t = new Target(this, meta, meta.costumes.map(makeCostume));
      this.targets.push(t);
      this.byName.set(meta.isStage ? '_stage_' : meta.name, t);
      if (meta.isStage) this.stage = t;
    }
    this.order = [...this.targets].sort((a, b) => a.meta.layerOrder - b.meta.layerOrder);
    for (const t of this.targets) setups[t.id]?.(this, t);
  }

  requestRedraw() { this.redrawRequested = true; }
  timer() { return (this.host.now() - this.startedAt) / 1000; }
  resetTimer() { this.startedAt = this.host.now(); }

  // ------------------------------------------------------------------ threads & events
  private startThread(t: Target, script: { spec: HatSpec; fn: (th: Thread) => any }): Thread {
    const existing = this.threads.find((th) => th.target === t && th.spec.id === script.spec.id);
    const th = existing ?? ({ target: t, spec: script.spec, gen: null, done: false, lastYield: undefined } as Thread);
    th.done = false;
    th.gen = script.fn(th);
    if (!existing) this.threads.push(th);
    return th;
  }

  startHats(type: HatSpec['type'], arg?: string, only?: Target): Thread[] {
    const started: Thread[] = [];
    const list = only ? [only] : [...this.order].reverse(); // front-most sprite first, like Scratch
    for (const t of list) {
      for (const s of t.scripts) {
        if (s.spec.type !== type) continue;
        if (s.spec.type === 'broadcast' && s.spec.arg.toLowerCase() !== str(arg).toLowerCase()) continue;
        if (s.spec.type === 'key' && s.spec.arg !== arg && s.spec.arg !== 'any') continue;
        started.push(this.startThread(t, s));
      }
    }
    return started;
  }

  greenFlag() {
    this.stopAll();
    this.startHats('flag');
  }
  broadcast(name: unknown) { this.startHats('broadcast', str(name)); }
  *broadcastAndWait(name: unknown): Generator<string | void, void, void> {
    const started = this.startHats('broadcast', str(name));
    yield 'w';
    while (started.some((th) => !th.done)) yield 'w';
  }
  stopAll() {
    for (const th of this.threads) th.done = true;
    this.threads = [];
    this.host.audio.stopAll();
    this.askQueue = [];
    this.askActive = null;
    this.cancelAsk?.();
    this.cancelAsk = null;
    for (const t of this.targets) t.bubble = null;
    this.requestRedraw();
  }
  stopOthers(t: Target, keep: Thread) {
    for (const th of this.threads) if (th.target === t && th !== keep) th.done = true;
  }

  /** One Scratch frame: run every thread, repeating passes until something needs a redraw. */
  step() {
    this.redrawRequested = false;
    const t0 = this.host.now();
    let again: boolean;
    do {
      again = false;
      for (let i = 0; i < this.threads.length; i++) {
        const th = this.threads[i];
        if (th.done || !th.gen) continue;
        try {
          const r = th.gen.next();
          if (r.done) th.done = true;
          else {
            th.lastYield = r.value;
            if (r.value === undefined) again = true;
          }
        } catch (e) {
          console.error(`script error in "${th.target.name}"`, e);
          th.done = true;
        }
      }
      this.threads = this.threads.filter((th) => !th.done);
    } while (again && !this.redrawRequested && this.host.now() - t0 < WORK_TIME);
  }

  *wait(secs: number): Generator<string | void, void, void> {
    this.requestRedraw();
    const end = this.host.now() + secs * 1000;
    yield 'w';
    while (this.host.now() < end) yield 'w';
  }

  // ------------------------------------------------------------------ input
  setKey(name: string, down: boolean) {
    if (down) {
      if (!this.keys.has(name)) { this.keys.add(name); this.startHats('key', name); }
    } else this.keys.delete(name);
  }
  keyPressed(key: unknown): boolean {
    const k = str(key).toLowerCase();
    return k === 'any' ? this.keys.size > 0 : this.keys.has(k);
  }
  /** Topmost visible sprite with a non-transparent pixel at the point, like Scratch's picking. */
  pick(x: number, y: number): Target | null {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const t = this.order[i];
      // like Scratch, fully ghosted (ghost 100) sprites cannot be clicked
      if (t.visible && t.effects.ghost < 100 && t.pointInside(x, y)) return t;
    }
    return null;
  }
  pointerDown(x: number, y: number) {
    this.mouseX = Math.round(x); this.mouseY = Math.round(y); this.mouseDown = true;
    const t = this.pick(x, y);
    if (t) this.startHats('click', undefined, t);
  }
  pointerMove(x: number, y: number) { this.mouseX = Math.round(x); this.mouseY = Math.round(y); }
  pointerUp() { this.mouseDown = false; }

  touching(t: Target, what: unknown): boolean {
    const name = str(what);
    if (name === '_mouse_') return t.visible && t.pointInside(this.mouseX, this.mouseY);
    if (name === '_edge_') return t.touchingEdge();
    const other = this.byName.get(name);
    return !!other && other !== t && t.touchingTarget(other);
  }
  current(menu: string): number {
    const d = new Date();
    switch (menu.toLowerCase()) {
      case 'year': return d.getFullYear();
      case 'month': return d.getMonth() + 1;
      case 'date': return d.getDate();
      case 'dayofweek': return d.getDay() + 1;
      case 'hour': return d.getHours();
      case 'minute': return d.getMinutes();
      case 'second': return d.getSeconds();
      default: return 0;
    }
  }

  // ------------------------------------------------------------------ layers
  goToLayer(t: Target, where: 'front' | 'back' | string) {
    if (t.isStage) return;
    this.order = this.order.filter((x) => x !== t);
    if (where === 'front') this.order.push(t);
    else this.order.splice(1, 0, t);
    this.requestRedraw();
  }
  moveLayers(t: Target, dir: string, n: unknown) {
    if (t.isStage) return;
    const i = this.order.indexOf(t);
    const j = Math.max(1, Math.min(this.order.length - 1, i + (dir === 'forward' ? 1 : -1) * Math.round(num(n))));
    this.order.splice(i, 1);
    this.order.splice(j, 0, t);
    this.requestRedraw();
  }

  // ------------------------------------------------------------------ ask & answer
  *ask(t: Target, question: unknown): Generator<string | void, void, void> {
    const entry: AskEntry = { t, q: str(question), answered: false };
    this.askQueue.push(entry);
    this.pumpAsk();
    while (!entry.answered) yield 'w';
  }
  private pumpAsk() {
    if (this.askActive || !this.askQueue.length) return;
    const e = (this.askActive = this.askQueue[0]);
    const hasBubble = !e.t.isStage && e.t.visible;
    if (hasBubble) e.t.say(e.q);
    this.cancelAsk = this.host.ask(e.q, hasBubble, (text) => {
      this.answer = text;
      if (hasBubble) e.t.say('');
      e.answered = true;
      this.askQueue.shift();
      this.askActive = null;
      this.cancelAsk = null;
      this.pumpAsk();
    });
  }

  // ------------------------------------------------------------------ monitors
  showVariable(name: string, on: boolean) { this.monitorVisible.set(name, on); this.requestRedraw(); }
  showList(name: string, on: boolean) { this.listVisible.set(name, on); this.requestRedraw(); }
  get audio() { return this.host.audio; }
}

export { bool };
