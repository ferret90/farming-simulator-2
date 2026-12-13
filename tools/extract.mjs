#!/usr/bin/env node
/**
 * Farming Simulator 2 - Scratch project extractor / transpiler.
 *
 *   node tools/extract.mjs path/to/Farming_Simulator_2_REUPLOAD.sb3 [--keep-data] [--keep-wav]
 *
 * Produces:
 *   public/assets/costumes/*.svg         original vector costumes
 *   public/assets/sounds/*.mp3           sounds (converted from WAV with ffmpeg, unless --keep-wav)
 *   src/generated/manifest.ts            sprites, costumes, sounds, initial variables/lists, monitors
 *   src/generated/scripts/<Sprite>.ts    every script, transpiled to readable TypeScript generators
 *   src/generated/index.ts               registry of all sprite setup functions
 *   tools/extract-report.json            what was converted and what was skipped
 *
 * By default the "fake database" lists (accounts, saves, chat ...) are emptied so that
 * other people's usernames/test data from the Scratch project do not land in a public repo.
 * Pass --keep-data to keep them exactly as they were in the .sb3.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith('--'));
const KEEP_DATA = args.includes('--keep-data');
const KEEP_WAV = args.includes('--keep-wav');
if (!input) {
  console.error('usage: node tools/extract.mjs <project.sb3> [--keep-data] [--keep-wav]');
  process.exit(1);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fs2-'));
execFileSync('unzip', ['-oq', path.resolve(input), '-d', tmp]);
const project = JSON.parse(fs.readFileSync(path.join(tmp, 'project.json'), 'utf8'));

// Lists that only exist because the Scratch version faked a server with lists.
// The real thing will come from the backend; their starting contents are test data.
const DB_LISTS = new Set([
  'userData', 'MoneyData', 'DiamondData', 'DataID', 'ItemsBoughtData', 'ItemsBoughtData2',
  'feedback', 'Chat', 'MessageID', 'Most Money', 'Most Diamonds', 'GiftUser', 'MoneyAmount',
  'SaveString', 'SaveStringID', 'Plots', 'Events', 'FS2 Accounts', 'Account ID Save link',
  'Item Save Test', 'CarrotsClicked', 'hello i like money', 'mfactory#', 'mines#',
]);

const J = JSON.stringify;
const report = { targets: 0, scripts: 0, blocks: 0, orphanBlocks: 0, orphanStacks: [], unknownOpcodes: {} };

// ---------------------------------------------------------------- assets
const outCostumes = path.join(ROOT, 'public/assets/costumes');
const outSounds = path.join(ROOT, 'public/assets/sounds');
fs.mkdirSync(outCostumes, { recursive: true });
fs.mkdirSync(outSounds, { recursive: true });

const copiedSounds = new Map();
function soundFile(sound) {
  const src = path.join(tmp, sound.md5ext);
  if (KEEP_WAV || sound.dataFormat !== 'wav') {
    fs.copyFileSync(src, path.join(outSounds, sound.md5ext));
    return `sounds/${sound.md5ext}`;
  }
  const name = `${sound.assetId}.mp3`;
  if (!copiedSounds.has(name)) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-codec:a', 'libmp3lame', '-q:a', '3', path.join(outSounds, name)]);
    copiedSounds.set(name, true);
  }
  return `sounds/${name}`;
}

// ---------------------------------------------------------------- manifest
const safe = (name) => name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'target';
const usedNames = new Set();
const targets = project.targets.map((t, index) => {
  let id = safe(t.name);
  while (usedNames.has(id)) id += '_';
  usedNames.add(id);
  for (const c of t.costumes) fs.copyFileSync(path.join(tmp, c.md5ext), path.join(outCostumes, c.md5ext));
  return {
    id,
    name: t.name,
    isStage: t.isStage,
    layerOrder: t.layerOrder,
    x: t.x ?? 0,
    y: t.y ?? 0,
    size: t.size ?? 100,
    direction: t.direction ?? 90,
    visible: t.visible ?? true,
    draggable: t.draggable ?? false,
    currentCostume: t.currentCostume,
    volume: t.volume ?? 100,
    costumes: t.costumes.map((c) => ({
      name: c.name,
      file: `costumes/${c.md5ext}`,
      rcx: c.rotationCenterX,
      rcy: c.rotationCenterY,
      res: c.bitmapResolution ?? 1,
    })),
    sounds: t.sounds.map((s) => ({ name: s.name, file: soundFile(s) })),
    _index: index,
  };
});

const stage = project.targets.find((t) => t.isStage);
const variables = {};
for (const v of Object.values(stage.variables)) variables[v[0]] = v[1];
const lists = {};
for (const l of Object.values(stage.lists)) lists[l[0]] = !KEEP_DATA && DB_LISTS.has(l[0]) ? [] : l[1];
const monitors = project.monitors
  .filter((m) => m.opcode === 'data_variable')
  .map((m) => ({ name: m.params.VARIABLE, mode: m.mode, visible: m.visible, x: m.x, y: m.y }));

// ---------------------------------------------------------------- transpiler
const HATS = new Set([
  'event_whenflagclicked', 'event_whenthisspriteclicked', 'event_whenbroadcastreceived', 'event_whenkeypressed',
]);

function compileTarget(t, meta) {
  const B = t.blocks;
  const lines = [];
  let scriptCount = 0;
  const unknown = (op) => {
    report.unknownOpcodes[op] = (report.unknownOpcodes[op] ?? 0) + 1;
    return `/* UNSUPPORTED ${op} */`;
  };

  const field = (b, name) => (b.fields[name] ? b.fields[name][0] : undefined);

  // ---- reporters / expressions
  function ex(inp) {
    if (!inp) return '""';
    const v = inp[1];
    if (Array.isArray(v)) {
      const type = v[0];
      if (type === 12) return `V[${J(v[1])}]`;
      if (type === 13) return `listJoin(L[${J(v[1])}])`;
      return J(v[1]);
    }
    if (typeof v === 'string') return reporter(v);
    if (Array.isArray(inp[2])) return J(inp[2][1]);
    return '""';
  }
  const BOOL_OPS = new Set(['operator_equals','operator_gt','operator_lt','operator_and','operator_or','operator_not','operator_contains','sensing_touchingobject','sensing_keypressed','data_listcontainsitem']);
  const cond = (inp) => {
    if (!inp) return 'false';
    const v = inp[1];
    const code = ex(inp);
    return typeof v === 'string' && !Array.isArray(B[v]) && BOOL_OPS.has(B[v].opcode) ? code : `bool(${code})`;
  };

  function reporter(id) {
    const b = B[id];
    if (Array.isArray(b)) return b[0] === 12 ? `V[${J(b[1])}]` : `listJoin(L[${J(b[1])}])`;
    const i = b.inputs;
    switch (b.opcode) {
      // menus
      case 'looks_costume': return J(field(b, 'COSTUME'));
      case 'looks_backdrops': return J(field(b, 'BACKDROP'));
      case 'sound_sounds_menu': return J(field(b, 'SOUND_MENU'));
      case 'sensing_touchingobjectmenu': return J(field(b, 'TOUCHINGOBJECTMENU'));
      case 'sensing_keyoptions': return J(field(b, 'KEY_OPTION'));
      case 'event_broadcast_menu': return J(field(b, 'BROADCAST_OPTION'));
      // data
      case 'data_variable': return `V[${J(field(b, 'VARIABLE'))}]`;
      case 'data_listcontents': return `listJoin(L[${J(field(b, 'LIST'))}])`;
      case 'data_itemoflist': return `itemOf(L[${J(field(b, 'LIST'))}], ${ex(i.INDEX)})`;
      case 'data_lengthoflist': return `L[${J(field(b, 'LIST'))}].length`;
      case 'data_listcontainsitem': return `listContains(L[${J(field(b, 'LIST'))}], ${ex(i.ITEM)})`;
      case 'data_itemnumoflist': return `itemNumOf(L[${J(field(b, 'LIST'))}], ${ex(i.ITEM)})`;
      // operators
      case 'operator_add': return `(num(${ex(i.NUM1)}) + num(${ex(i.NUM2)}))`;
      case 'operator_subtract': return `(num(${ex(i.NUM1)}) - num(${ex(i.NUM2)}))`;
      case 'operator_multiply': return `(num(${ex(i.NUM1)}) * num(${ex(i.NUM2)}))`;
      case 'operator_divide': return `(num(${ex(i.NUM1)}) / num(${ex(i.NUM2)}))`;
      case 'operator_mod': return `mod(${ex(i.NUM1)}, ${ex(i.NUM2)})`;
      case 'operator_round': return `Math.round(num(${ex(i.NUM)}))`;
      case 'operator_mathop': return `mathop(${J(field(b, 'OPERATOR'))}, ${ex(i.NUM)})`;
      case 'operator_equals': return `eq(${ex(i.OPERAND1)}, ${ex(i.OPERAND2)})`;
      case 'operator_gt': return `gt(${ex(i.OPERAND1)}, ${ex(i.OPERAND2)})`;
      case 'operator_lt': return `lt(${ex(i.OPERAND1)}, ${ex(i.OPERAND2)})`;
      case 'operator_and': return `(${cond(i.OPERAND1)} && ${cond(i.OPERAND2)})`;
      case 'operator_or': return `(${cond(i.OPERAND1)} || ${cond(i.OPERAND2)})`;
      case 'operator_not': return `!${cond(i.OPERAND)}`;
      case 'operator_join': return `(str(${ex(i.STRING1)}) + str(${ex(i.STRING2)}))`;
      case 'operator_contains': return `contains(${ex(i.STRING1)}, ${ex(i.STRING2)})`;
      case 'operator_letter_of': return `letterOf(${ex(i.LETTER)}, ${ex(i.STRING)})`;
      case 'operator_length': return `str(${ex(i.STRING)}).length`;
      case 'operator_random': return `random(${ex(i.FROM)}, ${ex(i.TO)})`;
      // sensing
      case 'sensing_answer': return 'rt.answer';
      case 'sensing_username': return 'rt.username';
      case 'sensing_current': return `rt.current(${J(field(b, 'CURRENTMENU'))})`;
      case 'sensing_touchingobject': return `rt.touching(t, ${ex(i.TOUCHINGOBJECTMENU)})`;
      case 'sensing_keypressed': return `rt.keyPressed(${ex(i.KEY_OPTION)})`;
      case 'sensing_timer': return 'rt.timer()';
      case 'sensing_mousex': return 'rt.mouseX';
      case 'sensing_mousey': return 'rt.mouseY';
      case 'sensing_mousedown': return 'rt.mouseDown';
      // looks
      case 'looks_costumenumbername': return `t.costumeNumberName(${J(field(b, 'NUMBER_NAME'))})`;
      case 'looks_backdropnumbername': return `rt.stage.costumeNumberName(${J(field(b, 'NUMBER_NAME'))})`;
      case 'looks_size': return 't.size';
      // motion
      case 'motion_xposition': return 't.x';
      case 'motion_yposition': return 't.y';
      default: return unknown(b.opcode);
    }
  }

  // ---- statements
  const pad = (n) => '  '.repeat(n);
  function stack(id, ind, out) {
    while (id) {
      const b = B[id];
      statement(b, ind, out);
      id = b.next;
    }
  }
  const sub = (b, name) => (b.inputs[name] && typeof b.inputs[name][1] === 'string' ? b.inputs[name][1] : null);

  function statement(b, ind, out) {
    const p = pad(ind);
    const i = b.inputs;
    const L = (name) => `L[${J(field(b, name))}]`;
    switch (b.opcode) {
      // data
      case 'data_setvariableto': return out.push(`${p}V[${J(field(b, 'VARIABLE'))}] = ${ex(i.VALUE)};`);
      case 'data_changevariableby':
        return out.push(`${p}V[${J(field(b, 'VARIABLE'))}] = num(V[${J(field(b, 'VARIABLE'))}]) + num(${ex(i.VALUE)});`);
      case 'data_showvariable': return out.push(`${p}rt.showVariable(${J(field(b, 'VARIABLE'))}, true);`);
      case 'data_hidevariable': return out.push(`${p}rt.showVariable(${J(field(b, 'VARIABLE'))}, false);`);
      case 'data_showlist': return out.push(`${p}rt.showList(${J(field(b, 'LIST'))}, true);`);
      case 'data_hidelist': return out.push(`${p}rt.showList(${J(field(b, 'LIST'))}, false);`);
      case 'data_addtolist': return out.push(`${p}${L('LIST')}.push(${ex(i.ITEM)});`);
      case 'data_deletealloflist': return out.push(`${p}${L('LIST')}.length = 0;`);
      case 'data_deleteoflist': return out.push(`${p}deleteAt(${L('LIST')}, ${ex(i.INDEX)});`);
      case 'data_insertatlist': return out.push(`${p}insertAt(${L('LIST')}, ${ex(i.INDEX)}, ${ex(i.ITEM)});`);
      case 'data_replaceitemoflist': return out.push(`${p}replaceAt(${L('LIST')}, ${ex(i.INDEX)}, ${ex(i.ITEM)});`);
      // looks
      case 'looks_show': return out.push(`${p}t.show();`);
      case 'looks_hide': return out.push(`${p}t.hide();`);
      case 'looks_say': return out.push(`${p}t.say(${ex(i.MESSAGE)});`);
      case 'looks_sayforsecs': return out.push(`${p}yield* t.sayFor(${ex(i.MESSAGE)}, ${ex(i.SECS)});`);
      case 'looks_think': return out.push(`${p}t.say(${ex(i.MESSAGE)}, 'think');`);
      case 'looks_switchcostumeto': return out.push(`${p}t.switchCostume(${ex(i.COSTUME)});`);
      case 'looks_nextcostume': return out.push(`${p}t.nextCostume();`);
      case 'looks_switchbackdropto': return out.push(`${p}rt.stage.switchCostume(${ex(i.BACKDROP)});`);
      case 'looks_seteffectto': return out.push(`${p}t.setEffect(${J(field(b, 'EFFECT'))}, ${ex(i.VALUE)});`);
      case 'looks_changeeffectby': return out.push(`${p}t.changeEffect(${J(field(b, 'EFFECT'))}, ${ex(i.CHANGE)});`);
      case 'looks_cleargraphiceffects': return out.push(`${p}t.clearEffects();`);
      case 'looks_gotofrontback': return out.push(`${p}rt.goToLayer(t, ${J(field(b, 'FRONT_BACK'))});`);
      case 'looks_goforwardbackwardlayers':
        return out.push(`${p}rt.moveLayers(t, ${J(field(b, 'FORWARD_BACKWARD'))}, ${ex(i.NUM)});`);
      case 'looks_setsizeto': return out.push(`${p}t.size = num(${ex(i.SIZE)});`);
      // motion
      case 'motion_gotoxy': return out.push(`${p}t.setXY(num(${ex(i.X)}), num(${ex(i.Y)}));`);
      case 'motion_changexby': return out.push(`${p}t.setXY(t.x + num(${ex(i.DX)}), t.y);`);
      case 'motion_changeyby': return out.push(`${p}t.setXY(t.x, t.y + num(${ex(i.DY)}));`);
      case 'motion_setx': return out.push(`${p}t.setXY(num(${ex(i.X)}), t.y);`);
      case 'motion_sety': return out.push(`${p}t.setXY(t.x, num(${ex(i.Y)}));`);
      case 'motion_glidesecstoxy':
        return out.push(`${p}yield* t.glideTo(num(${ex(i.SECS)}), num(${ex(i.X)}), num(${ex(i.Y)}));`);
      // sound
      case 'sound_play': return out.push(`${p}t.playSound(${ex(i.SOUND_MENU)});`);
      case 'sound_playuntildone': return out.push(`${p}yield* t.playSoundUntilDone(${ex(i.SOUND_MENU)});`);
      case 'sound_stopallsounds': return out.push(`${p}rt.audio.stopAll();`);
      case 'sound_setvolumeto': return out.push(`${p}t.setVolume(num(${ex(i.VOLUME)}));`);
      // events
      case 'event_broadcast': return out.push(`${p}rt.broadcast(${ex(i.BROADCAST_INPUT)});`);
      case 'event_broadcastandwait': return out.push(`${p}yield* rt.broadcastAndWait(${ex(i.BROADCAST_INPUT)});`);
      // sensing
      case 'sensing_askandwait': return out.push(`${p}yield* rt.ask(t, ${ex(i.QUESTION)});`);
      // control
      case 'control_wait': return out.push(`${p}yield* rt.wait(num(${ex(i.DURATION)}));`);
      case 'control_wait_until': return out.push(`${p}while (!${cond(i.CONDITION)}) yield 'w';`);
      case 'control_forever': {
        out.push(`${p}while (true) {`);
        stack(sub(b, 'SUBSTACK'), ind + 1, out);
        out.push(`${p}  yield;`, `${p}}`);
        return;
      }
      case 'control_repeat': {
        const v = `n${ind}`;
        out.push(`${p}for (let ${v}c = 0, ${v} = Math.round(num(${ex(i.TIMES)})); ${v}c < ${v}; ${v}c++) {`);
        stack(sub(b, 'SUBSTACK'), ind + 1, out);
        out.push(`${p}  yield;`, `${p}}`);
        return;
      }
      case 'control_repeat_until': {
        out.push(`${p}while (!${cond(i.CONDITION)}) {`);
        stack(sub(b, 'SUBSTACK'), ind + 1, out);
        out.push(`${p}  yield;`, `${p}}`);
        return;
      }
      case 'control_if': {
        out.push(`${p}if (${cond(i.CONDITION)}) {`);
        stack(sub(b, 'SUBSTACK'), ind + 1, out);
        out.push(`${p}}`);
        return;
      }
      case 'control_if_else': {
        out.push(`${p}if (${cond(i.CONDITION)}) {`);
        stack(sub(b, 'SUBSTACK'), ind + 1, out);
        out.push(`${p}} else {`);
        stack(sub(b, 'SUBSTACK2'), ind + 1, out);
        out.push(`${p}}`);
        return;
      }
      case 'control_stop': {
        const opt = field(b, 'STOP_OPTION');
        if (opt === 'all') return out.push(`${p}rt.stopAll();`, `${p}return;`);
        if (opt === 'this script') return out.push(`${p}return;`);
        if (opt === 'other scripts in sprite' || opt === 'other scripts in stage') return out.push(`${p}rt.stopOthers(t, th);`);
        return out.push(`${p}/* UNSUPPORTED stop ${opt} */`);
      }
      default:
        out.push(`${p}${unknown(b.opcode)}`);
    }
  }

  // ---- scripts
  const body = [];
  for (const [id, b] of Object.entries(B)) {
    if (Array.isArray(b)) continue;
    report.blocks++;
  }
  for (const [id, b] of Object.entries(B)) {
    if (Array.isArray(b) || !b.topLevel) continue;
    if (!HATS.has(b.opcode)) {
      // a loose stack that no event ever runs (scratch-pad blocks in the editor)
      let n = 0;
      for (let cur = id; cur; cur = B[cur].next) n++;
      report.orphanBlocks += n;
      report.orphanStacks.push({ target: t.name, first: b.opcode, blocks: n });
      continue;
    }
    let reg;
    switch (b.opcode) {
      case 'event_whenflagclicked': reg = `{ type: 'flag', id: ${J(id)} }`; break;
      case 'event_whenthisspriteclicked': reg = `{ type: 'click', id: ${J(id)} }`; break;
      case 'event_whenbroadcastreceived': reg = `{ type: 'broadcast', arg: ${J(field(b, 'BROADCAST_OPTION'))}, id: ${J(id)} }`; break;
      case 'event_whenkeypressed': reg = `{ type: 'key', arg: ${J(field(b, 'KEY_OPTION'))}, id: ${J(id)} }`; break;
    }
    const out = [];
    stack(b.next, 2, out);
    body.push(`  t.on(${reg}, function* (th) {`, ...out, `  });`, '');
    scriptCount++;
    report.scripts++;
  }

  const usesTh = body.some((l) => l.includes(', th)'));
  const src = [
    `// Generated by tools/extract.mjs from the Scratch project - sprite "${t.name}".`,
    `// Edit freely: this is the starting point for the port, not a build artifact.`,
    `/* eslint-disable */`,
    `import type { Runtime } from '../../runtime/runtime';`,
    `import type { Target } from '../../runtime/target';`,
    `import { num, str, bool, eq, gt, lt, mod, mathop, contains, letterOf, random, listJoin, itemOf, itemNumOf, listContains, insertAt, deleteAt, replaceAt } from '../../runtime/ops';`,
    ``,
    `export function setup(rt: Runtime, t: Target): void {`,
    `  const V = rt.vars;`,
    `  const L = rt.lists;`,
    ``,
    ...body,
    `}`,
    ``,
  ].join('\n');
  return { src, scriptCount };
}

// ---------------------------------------------------------------- emit
const scriptsDir = path.join(ROOT, 'src/generated/scripts');
fs.mkdirSync(scriptsDir, { recursive: true });
for (const f of fs.readdirSync(scriptsDir)) fs.unlinkSync(path.join(scriptsDir, f));

for (const [idx, t] of project.targets.entries()) {
  const { src } = compileTarget(t, targets[idx]);
  fs.writeFileSync(path.join(scriptsDir, `${targets[idx].id}.ts`), src);
  report.targets++;
}

const indexLines = [
  '// Generated by tools/extract.mjs',
  `import type { Runtime } from '../runtime/runtime';`,
  `import type { Target } from '../runtime/target';`,
  ...targets.map((t) => `import { setup as s_${t.id} } from './scripts/${t.id}';`),
  '',
  `export const setups: Record<string, (rt: Runtime, t: Target) => void> = {`,
  ...targets.map((t) => `  ${J(t.id)}: s_${t.id},`),
  '};',
  '',
];
fs.writeFileSync(path.join(ROOT, 'src/generated/index.ts'), indexLines.join('\n'));

const manifest = {
  targets: targets.map(({ _index, ...t }) => t),
  variables,
  lists,
  monitors,
};
fs.writeFileSync(
  path.join(ROOT, 'src/generated/manifest.ts'),
  `// Generated by tools/extract.mjs\nimport type { Manifest } from '../runtime/types';\n\nexport const manifest: Manifest = ${JSON.stringify(manifest, null, 1)};\n`,
);
fs.writeFileSync(path.join(ROOT, 'tools/extract-report.json'), JSON.stringify(report, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(
  `targets ${report.targets}, scripts ${report.scripts}, orphan blocks skipped ${report.orphanBlocks}, unsupported: ${JSON.stringify(report.unknownOpcodes)}`,
);
