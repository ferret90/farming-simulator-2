import type { AudioHost } from '../runtime/types';

/** Web Audio implementation of the runtime's audio interface. */
export class WebAudio implements AudioHost {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private active = new Set<() => void>();
  constructor(private base: string) {}

  private get context() {
    return (this.ctx ??= new AudioContext());
  }
  resume() { return this.context.resume(); }

  private load(file: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(file);
    if (!p) {
      p = fetch(`${this.base}assets/${file}`)
        .then((r) => r.arrayBuffer())
        .then((b) => this.context.decodeAudioData(b))
        .catch((e) => { console.warn('[audio] failed to load', file, e); return null; });
      this.buffers.set(file, p);
    }
    return p;
  }
  preload(files: string[]) { for (const f of new Set(files)) void this.load(f); }

  play(_key: string, file: string, volume: number, done?: () => void): () => void {
    let stopped = false;
    let src: AudioBufferSourceNode | null = null;
    const finish = () => {
      if (src) { src.onended = null; try { src.stop(); } catch { /* already stopped */ } }
      this.active.delete(stop);
      if (!stopped) { stopped = true; done?.(); }
    };
    const stop = () => { stopped = true; finish(); done?.(); };
    this.active.add(stop);
    void this.load(file).then((buf) => {
      if (stopped || !buf) { if (!buf) finish(); return; }
      src = this.context.createBufferSource();
      src.buffer = buf;
      const gain = this.context.createGain();
      gain.gain.value = Math.max(0, Math.min(1, volume));
      src.connect(gain).connect(this.context.destination);
      src.onended = finish;
      src.start();
    });
    return stop;
  }
  stopAll() { for (const s of [...this.active]) s(); }
}
