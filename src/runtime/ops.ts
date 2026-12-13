// Scratch 3 value semantics (ported from scratch-vm's cast.js) so comparisons, math on strings,
// list indexing etc. behave exactly like the original project.

export function num(v: unknown): number {
  if (typeof v === 'number') return Number.isNaN(v) ? 0 : v;
  const n = Number(v);
  return Number.isNaN(n) ? 0 : n;
}
export function str(v: unknown): string {
  return String(v);
}
export function bool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    if (v === '' || v === '0' || v.toLowerCase() === 'false') return false;
    return true;
  }
  return Boolean(v);
}
const isWhite = (v: unknown) => typeof v === 'string' && /^\s*$/.test(v);
export function compare(a: unknown, b: unknown): number {
  let n1 = Number(a);
  let n2 = Number(b);
  if (n1 === 0 && isWhite(a)) n1 = NaN;
  else if (n2 === 0 && isWhite(b)) n2 = NaN;
  if (Number.isNaN(n1) || Number.isNaN(n2)) {
    const s1 = String(a).toLowerCase();
    const s2 = String(b).toLowerCase();
    return s1 < s2 ? -1 : s1 > s2 ? 1 : 0;
  }
  if ((n1 === Infinity && n2 === Infinity) || (n1 === -Infinity && n2 === -Infinity)) return 0;
  return n1 - n2;
}
export const eq = (a: unknown, b: unknown) => compare(a, b) === 0;
export const gt = (a: unknown, b: unknown) => compare(a, b) > 0;
export const lt = (a: unknown, b: unknown) => compare(a, b) < 0;

export function mod(a: unknown, b: unknown): number {
  const x = num(a);
  const y = num(b);
  let r = x % y;
  if (r / y < 0) r += y;
  return r;
}
export function mathop(op: string, v: unknown): number {
  const n = num(v);
  switch (op) {
    case 'abs': return Math.abs(n);
    case 'floor': return Math.floor(n);
    case 'ceiling': return Math.ceil(n);
    case 'sqrt': return Math.sqrt(n);
    case 'sin': return Math.round(Math.sin((Math.PI * n) / 180) * 1e10) / 1e10;
    case 'cos': return Math.round(Math.cos((Math.PI * n) / 180) * 1e10) / 1e10;
    case 'tan': return Math.tan((Math.PI * n) / 180);
    case 'asin': return (Math.asin(n) * 180) / Math.PI;
    case 'acos': return (Math.acos(n) * 180) / Math.PI;
    case 'atan': return (Math.atan(n) * 180) / Math.PI;
    case 'ln': return Math.log(n);
    case 'log': return Math.log(n) / Math.LN10;
    case 'e ^': return Math.exp(n);
    case '10 ^': return Math.pow(10, n);
    default: return 0;
  }
}
export function contains(a: unknown, b: unknown): boolean {
  return String(a).toLowerCase().includes(String(b).toLowerCase());
}
export function letterOf(letter: unknown, s: unknown): string {
  const i = num(letter) - 1;
  const t = String(s);
  return i < 0 || i >= t.length ? '' : t.charAt(i);
}
const isInt = (v: unknown) => (typeof v === 'number' ? Number.isNaN(v) || v === parseInt(String(v), 10) : !String(v).includes('.'));
export function random(a: unknown, b: unknown): number {
  let lo = num(a);
  let hi = num(b);
  if (lo === hi) return lo;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (isInt(a) && isInt(b)) return lo + Math.floor(Math.random() * (hi + 1 - lo));
  return Math.random() * (hi - lo) + lo;
}

// ---- lists (1-based, same index rules as Scratch)
const INVALID = -1;
function listIndex(index: unknown, length: number, acceptAll = false): number | 'all' {
  if (typeof index !== 'number') {
    if (index === 'all' && acceptAll) return 'all';
    if (index === 'last') return length > 0 ? length : INVALID;
    if (index === 'random' || index === 'any') return length > 0 ? 1 + Math.floor(Math.random() * length) : INVALID;
  }
  const i = Math.floor(num(index));
  if (i < 1 || i > length) return INVALID;
  return i;
}
export function listJoin(list: unknown[]): string {
  let allSingle = true;
  for (const x of list) {
    if (!(typeof x === 'string' && x.length === 1)) { allSingle = false; break; }
  }
  return list.join(allSingle ? '' : ' ');
}
export function itemOf(list: unknown[], index: unknown): unknown {
  const i = listIndex(index, list.length);
  return i === INVALID || i === 'all' ? '' : list[i - 1];
}
export function itemNumOf(list: unknown[], item: unknown): number {
  for (let i = 0; i < list.length; i++) if (eq(list[i], item)) return i + 1;
  return 0;
}
export function listContains(list: unknown[], item: unknown): boolean {
  return list.some((x) => eq(x, item));
}
export function insertAt(list: unknown[], index: unknown, item: unknown): void {
  const i = listIndex(index, list.length + 1);
  if (i === INVALID || i === 'all') return;
  list.splice(i - 1, 0, item);
}
export function deleteAt(list: unknown[], index: unknown): void {
  const i = listIndex(index, list.length, true);
  if (i === 'all') list.length = 0;
  else if (i !== INVALID) list.splice(i - 1, 1);
}
export function replaceAt(list: unknown[], index: unknown, item: unknown): void {
  const i = listIndex(index, list.length);
  if (i === INVALID || i === 'all') return;
  list[i - 1] = item;
}
