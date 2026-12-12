// The rules modules' procedures (modules/<id>-core/procedures/*.json), run by the same runner the
// Atlas uses (modules/tools/procedures.js, EVENTS_FORMAT.md). The Companion runs the ones a character
// needs while it is built: "origin" (Heph 2026-12-08: "origins should be a Procedure").
import '../../../modules/tools/procedures.js';

export interface ProcedureRoll {
  roll: string;
  total: number;
  label?: string;
  // A roll step with "need": the number to meet or beat, and whether it did.
  need?: number;
  pass?: boolean;
  // Picked by the player instead of rolled.
  chosen?: boolean;
}

export interface ProcedureEntry {
  proc: string;
  rolls: ProcedureRoll[];
  text: string[];
  warnings: string[];
  // Entry ids handed out by "gain" steps and rows (a rolled starting spellbook's spells).
  gains: string[];
  result?: unknown;
}

interface ProcedureFile {
  rules?: string[];
}

// What the runner gives the procedures it loaded for one ruleset (see load() in procedures.js).
export interface ProcedureLib {
  procs: Record<string, unknown>;
  aliases: Record<string, string>;
}

interface Runner {
  load(ruleset: string, rules: unknown[], mod: unknown): ProcedureLib;
  run(lib: ProcedureLib, name: string, ctx: { rng: { die(sides: number): number }; vars?: Record<string, unknown>; chosen?: Record<string, number> }): ProcedureEntry;
  choices(lib: ProcedureLib, name: string): ProcedureChoices | null;
}

// What a player may pick instead of rolling a procedure's first branching roll (a starting spellbook): see choices() in
// procedures.js.
export interface ProcedureChoices {
  as: string;
  options: { value: number; label: string }[];
}

const runner = (globalThis as unknown as { HexmarchProcedures: Runner }).HexmarchProcedures;

const files = import.meta.glob<ProcedureFile>('../../../modules/*-core/procedures/*.json', { eager: true, import: 'default' });

// The files that serve a ruleset, the ones made for fewer rulesets first, so a ruleset's own
// procedures come before those it shares with the rulesets it extends.
export function proceduresFor(ruleset: string, list: ProcedureFile[] = Object.values(files)): ProcedureLib {
  const serving = list.filter((f) => Array.isArray(f?.rules) && f.rules.includes(ruleset));
  return runner.load(ruleset, serving.sort((a, b) => a.rules!.length - b.rules!.length), null);
}

export function hasProcedure(lib: ProcedureLib, name: string): boolean {
  return name in lib.procs || (name in lib.aliases && lib.aliases[name] in lib.procs);
}

// Runs one procedure, rolling each die with rollDie (1..sides).
// `vars` are what the procedure's steps can read ({circle}, {magic}).
// `chosen` sets a roll the player picked instead ({<as>: value}, from procedureChoices).
export function runProcedure(lib: ProcedureLib, name: string, rollDie: (sides: number) => number, vars: Record<string, unknown> = {}, chosen?: Record<string, number>): ProcedureEntry {
  return runner.run(lib, name, { rng: { die: rollDie }, vars, ...(chosen ? { chosen } : {}) });
}

export function procedureChoices(lib: ProcedureLib, name: string): ProcedureChoices | null {
  return hasProcedure(lib, name) ? runner.choices(lib, name) : null;
}
