// The rules modules' procedures (modules/<id>-core/procedures/*.json, EVENTS_FORMAT.md), for any app (Heph 2026-12-12:
// procedures are split by what they touch, and their runner belongs to the shared engine). The runner itself is still
// modules/tools/procedures.js, because the Atlas page inlines that file and the data repo's build copies modules/tools.
import '../modules/tools/procedures.js';

export interface ProcedureRoll {
  roll: string;
  total: number;
  label?: string;
  need?: number;
  pass?: boolean;
  chosen?: boolean;
}

// One Events log entry, as the runner makes it.
export interface ProcedureEntry {
  proc: string;
  rolls: ProcedureRoll[];
  text: string[];
  warnings: string[];
  gains?: string[];
  effects?: unknown[];
  result?: unknown;
}

export interface ProcedureFile {
  rules?: string[];
}

export interface ProcedureLib {
  procs: Record<string, unknown>;
  aliases: Record<string, string>;
}

// What the referee may pick instead of rolling (a choose step, such as "Did they return home?"): choices() in procedures.js.
export interface ProcedureChoices {
  as: string;
  options: { value: number; label: string }[];
}

interface Runner {
  load(ruleset: string, rules: unknown[], mod: unknown): ProcedureLib;
  run(lib: ProcedureLib, name: string, ctx: { rng: { die(sides: number): number }; vars?: Record<string, unknown>; chosen?: Record<string, number> }): ProcedureEntry;
  choices(lib: ProcedureLib, name: string): ProcedureChoices | null;
}

const runner = (globalThis as unknown as { HexmarchProcedures: Runner }).HexmarchProcedures;

const files = import.meta.glob<ProcedureFile>('../modules/*-core/procedures/*.json', { eager: true, import: 'default' });

// A module's own procedures (its built events.json "procedures"), which win over the ruleset's of the same name.
export interface ModuleProcedures {
  procedures?: Record<string, unknown>;
}

// The procedures serving a ruleset: the files made for fewer rulesets first, so a ruleset's own procedures come before
// those it shares with the rulesets it extends; then a module's layer on top, when given.
export function proceduresFor(ruleset: string, mod: ModuleProcedures | null = null, list: ProcedureFile[] = Object.values(files)): ProcedureLib {
  const serving = list.filter((f) => Array.isArray(f?.rules) && f.rules.includes(ruleset));
  return runner.load(ruleset, serving.sort((a, b) => a.rules!.length - b.rules!.length), mod);
}

export function hasProcedure(lib: ProcedureLib, name: string): boolean {
  return name in lib.procs || (name in lib.aliases && lib.aliases[name] in lib.procs);
}

// A fair die from the browser's random source (1..sides).
export function rollDie(sides: number): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return 1 + (a[0] % Math.max(1, Math.floor(sides)));
}

export function runProcedure(lib: ProcedureLib, name: string, die: (sides: number) => number = rollDie, vars: Record<string, unknown> = {}, chosen?: Record<string, number>): ProcedureEntry {
  return runner.run(lib, name, { rng: { die }, vars, ...(chosen ? { chosen } : {}) });
}

export function procedureChoices(lib: ProcedureLib, name: string): ProcedureChoices | null {
  return hasProcedure(lib, name) ? runner.choices(lib, name) : null;
}
