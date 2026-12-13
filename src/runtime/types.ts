export interface CostumeMeta { name: string; file: string; rcx: number; rcy: number; res: number }
export interface SoundMeta { name: string; file: string }
export interface TargetMeta {
  id: string;
  name: string;
  isStage: boolean;
  layerOrder: number;
  x: number;
  y: number;
  size: number;
  direction: number;
  visible: boolean;
  draggable: boolean;
  currentCostume: number;
  volume: number;
  costumes: CostumeMeta[];
  sounds: SoundMeta[];
}
export interface MonitorMeta { name: string; mode: string; visible: boolean; x: number; y: number }
export interface Manifest {
  targets: TargetMeta[];
  variables: Record<string, unknown>;
  lists: Record<string, unknown[]>;
  monitors: MonitorMeta[];
}

export type HatSpec =
  | { type: 'flag'; id: string }
  | { type: 'click'; id: string }
  | { type: 'broadcast'; arg: string; id: string }
  | { type: 'key'; arg: string; id: string };

/** A Scratch script. `yield` = "run me again next pass" (loop iteration); `yield 'w'` = blocked on a wait. */
export type ScriptFn = (th: Thread) => Generator<string | void, void, void>;

export interface Thread {
  target: import('./target').Target;
  spec: HatSpec;
  gen: Generator<string | void, void, void> | null;
  done: boolean;
  lastYield: string | void;
}

/** Everything the core runtime needs from the platform (browser or test harness). */
export interface Host {
  now(): number;
  audio: AudioHost;
  ask(question: string, hasBubble: boolean, answer: (text: string) => void): () => void;
}
export interface AudioHost {
  /** start a sound; `done` is called when it ends (or is stopped). Returns a stop function. */
  play(key: string, file: string, volume: number, done?: () => void): () => void;
  stopAll(): void;
}
