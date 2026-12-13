// Runs the real transpiled game logic with a virtual clock - no browser needed.
//   npm test
import assert from 'node:assert/strict';
import { makeRuntime } from './harness';

const errors: unknown[][] = [];
console.error = (...a) => { errors.push(a); };

const h = await makeRuntime();
const rt = h.rt;
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
const clickAt = (name: string) => { const t = rt.byName.get(name)!; rt.pointerDown(t.x, t.y); rt.pointerUp(); };

rt.greenFlag();
h.seconds(3);

test('green flag runs every start script without errors', () => {
  assert.equal(errors.length, 0, String(errors[0]?.[1]));
  assert.ok(rt.threads.length > 10);
});
test('fake-database lists start empty (no test accounts shipped)', () => {
  for (const l of ['userData', 'MoneyData', 'FS2 Accounts', 'Chat', 'feedback']) assert.equal(rt.lists[l].length, 0, l);
  assert.ok(rt.lists['Achievements'].length > 0, 'content lists are kept');
});
test('notice popup shows on this version and is dismissed by clicking it', () => {
  assert.equal(rt.pick(0, 18)?.name, 'FS2_POPUP');
  rt.pointerDown(0, 18); rt.pointerUp(); h.seconds(1);
  assert.equal(rt.byName.get('FS2_POPUP')!.visible, false);
});
test('title screen Play button starts the farm and the carrot spawns', () => {
  assert.equal(rt.pick(0, 18)?.name, 'FS2_START');
  rt.pointerDown(0, 18); rt.pointerUp(); h.seconds(25);
  assert.equal(rt.byName.get('Sprite1')!.visible, true);
});
test('clicking the carrot pays $2, counts the click, gives exp and hides it', () => {
  const money = Number(rt.vars['Money']);
  clickAt('Sprite1'); h.frames(3);
  assert.equal(Number(rt.vars['Money']), money + 2);
  assert.equal(Number(rt.vars['carrotsclicked']), 1);
  assert.ok(Number(rt.vars['exp']) >= 1);
  assert.equal(rt.byName.get('Sprite1')!.visible, false);
});
test('the carrot comes back after a random 5-20 s wait', () => {
  h.seconds(21);
  assert.equal(rt.byName.get('Sprite1')!.visible, true);
});
test('Scratch value semantics: "10" > "9" numerically, "a" = "A"', async () => {
  const { gt, eq, num } = await import('../src/runtime/ops');
  assert.ok(gt('10', '9')); assert.ok(eq('a', 'A')); assert.equal(num('abc'), 0);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e as Error).message); }
}
console.log(failed ? `${failed} failed` : `all ${tests.length} passed`);
process.exit(failed ? 1 : 0);
