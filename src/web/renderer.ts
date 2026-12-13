import type { Runtime } from '../runtime/runtime';
import type { Target } from '../runtime/target';
import { str } from '../runtime/ops';

const SANS = 'Helvetica, Arial, sans-serif';

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  constructor(private canvas: HTMLCanvasElement, private rt: Runtime) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Match the backing store to the displayed size so SVGs stay sharp. */
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.round((w * 3) / 4);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  draw() {
    const { ctx, canvas, rt } = this;
    const k = canvas.width / 480;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 480, 360);
    for (const t of rt.order) if (t.visible || t.isStage) this.drawTarget(t);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    this.drawMonitors();
    for (const t of rt.order) if (t.visible && t.bubble) this.drawBubble(t);
  }

  private drawTarget(t: Target) {
    const { ctx } = this;
    const c = t.costume;
    if (!c?.image) return;
    const e = t.effects;
    ctx.save();
    ctx.translate(240 + t.x, 180 - t.y);
    const s = t.size / 100;
    ctx.scale(s, s);
    if (t.direction !== 90) ctx.rotate(((t.direction - 90) * Math.PI) / 180);
    ctx.globalAlpha = Math.max(0, Math.min(1, 1 - e.ghost / 100));
    const filters: string[] = [];
    if (e.color) filters.push(`hue-rotate(${(e.color * 360) / 200}deg)`);
    if (e.brightness) filters.push(`brightness(${Math.max(0, 1 + e.brightness / 100)})`);
    if (filters.length) ctx.filter = filters.join(' ');
    ctx.drawImage(c.image, -c.meta.rcx, -c.meta.rcy, c.width, c.height);
    ctx.restore();
  }

  private drawMonitors() {
    const { ctx, rt } = this;
    for (const m of rt.manifest.monitors) {
      if (!rt.monitorVisible.get(m.name)) continue;
      const value = str(rt.vars[m.name] ?? '');
      const label = m.name.charAt(0).toUpperCase() + m.name.slice(1);
      const text = `${label}: ${value}`;

      // Plain text HUD: preserve each monitor's original position and live value,
      // but remove Scratch-style label and value backgrounds.
      ctx.save();
      ctx.font = `bold 13px ${SANS}`;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillStyle = '#fff';
      ctx.strokeText(text, m.x + 2, m.y + 11);
      ctx.fillText(text, m.x + 2, m.y + 11);
      ctx.restore();
    }
  }

  private drawBubble(t: Target) {
    const { ctx } = this;
    const b = t.bubble!;
    ctx.save();
    ctx.font = `14px ${SANS}`;
    ctx.textBaseline = 'top';
    // wrap at 170px like Scratch
    const lines: string[] = [];
    for (const para of b.text.split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const test = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(test).width > 170) { lines.push(line); line = word; } else line = test;
      }
      lines.push(line);
    }
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width), 16);
    const w = textW + 20;
    const h = lines.length * 17 + 14;
    const bb = t.bounds();
    let x = 240 + bb.right - 6;
    let flip = false;
    if (x + w > 480) { x = 240 + bb.left + 6 - w; flip = true; }
    x = Math.max(2, Math.min(478 - w, x));
    let y = 180 - bb.top - h - 10;
    y = Math.max(2, y);
    this.rounded(x, y, w, h, 12, '#fff', '#bbb');
    ctx.beginPath();
    const tx = flip ? x + w - 20 : x + 14;
    ctx.moveTo(tx, y + h);
    ctx.lineTo(flip ? tx + 8 : tx - 6, y + h + 9);
    ctx.lineTo(tx + 8, y + h);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.fillStyle = '#575e75';
    lines.forEach((l, i) => ctx.fillText(l, x + 10, y + 7 + i * 17));
    ctx.restore();
  }
}
