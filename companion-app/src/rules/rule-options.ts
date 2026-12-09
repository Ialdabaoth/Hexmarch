// Optional rules (Heph 2026-12-09): an option is its own small rules module (modules/<id>/module.json, format
// hexmarch-rules/1, "kind": "option") with "extends": the module it changes, and no "ruleset" of its own. Module
// kinds keep Scribe's lists apart: "rules" (a core), "option" (a rules add-on), "setting" (campaign content). Its rules.json holds only
// what it changes. A campaign turns one on by having it in its lockfile (Scribe's checkboxes); the Companion layers
// the ones turned on over each built-in ruleset they extend, in lockfile order. "requires" and "conflicts" (WORKFLOWS.md
// dependency fields) are checked here too: an option whose needs aren't met, or that conflicts with one already on,
// stays off, and the reason is reported.

import { CORE_RULES } from './core-modules';
import { RULESETS, Ruleset, extendRules, type RulesetOptions } from './rules';
import { validateRules } from './validate';

export interface RuleOption {
  id: string;
  title: string;
  version: string;
  // The module it changes ("mm-core").
  extends: string;
  requires: string[];
  conflicts: string[];
  rules: Partial<RulesetOptions>;
}

interface OptionManifest {
  format?: string;
  kind?: string;
  id?: string;
  title?: string;
  version?: string;
  ruleset?: string;
  extends?: string;
  requires?: Record<string, string> | string[];
  conflicts?: Record<string, string> | string[];
  rules?: string;
}

const manifests = import.meta.glob<OptionManifest>('../../../modules/*/module.json', { eager: true, import: 'default' });
// An option's rules file is its folder's rules.json.
const rulesFiles = import.meta.glob<Partial<RulesetOptions>>('../../../modules/*/rules.json', { eager: true, import: 'default' });

// {"e9-core": "^0.1"} or ["e9-core"]: the module ids.
const idsOf = (x: OptionManifest['requires']): string[] => (Array.isArray(x) ? x.filter((s) => typeof s === 'string') : x && typeof x === 'object' ? Object.keys(x) : []);

export function optionsFrom(list: { manifest: OptionManifest; rules?: Partial<RulesetOptions> }[]): RuleOption[] {
  const out: RuleOption[] = [];
  for (const { manifest: m, rules } of list) {
    if (!m || !/^hexmarch-rules\//.test(m.format ?? '') || m.kind !== 'option' || !m.id || !m.version || !m.extends || m.ruleset || !rules) continue;
    out.push({ id: m.id, title: m.title ?? m.id, version: m.version, extends: m.extends, requires: idsOf(m.requires), conflicts: idsOf(m.conflicts), rules });
  }
  return out;
}

export const RULE_OPTIONS: RuleOption[] = optionsFrom(
  Object.entries(manifests).map(([path, manifest]) => {
    const dir = path.slice(0, -'module.json'.length);
    return { manifest, rules: manifest?.rules === 'rules.json' ? rulesFiles[dir + 'rules.json'] : undefined };
  })
);

// The modules a built-in ruleset is made of, its own first: mm -> mm-core, e9-core.
export function moduleChain(rulesetId: string): string[] {
  const chain: string[] = [];
  let mod: string | undefined = CORE_RULES[rulesetId]?.module;
  while (mod && !chain.includes(mod)) {
    chain.push(mod);
    mod = Object.values(CORE_RULES).find((c) => c.module === mod)?.extends || undefined;
  }
  return chain;
}

export interface Applied {
  options: RulesetOptions;
  // The options layered on, in order.
  on: RuleOption[];
  // Options left off, and why.
  off: { option: RuleOption; reason: string }[];
}

// Layers the options turned on (by module id, in order) that extend one of `chain`'s modules over `base`.
export function applyOptions(base: RulesetOptions, chain: string[], enabled: string[], all: RuleOption[] = RULE_OPTIONS): Applied {
  const on: RuleOption[] = [];
  const off: Applied['off'] = [];
  let options = base;
  const present = new Set([...chain, ...enabled]);
  for (const id of enabled) {
    const o = all.find((x) => x.id === id);
    if (!o || !chain.includes(o.extends)) continue;
    const missing = o.requires.filter((r) => !present.has(r));
    const clash = on.find((x) => x.conflicts.includes(o.id) || o.conflicts.includes(x.id));
    let reason = missing.length ? `needs ${missing.join(', ')}` : clash ? `conflicts with ${clash.title}` : '';
    let next: RulesetOptions | undefined;
    if (!reason) {
      next = extendRules(options, { ...o.rules, id: base.id, name: base.name, equipment: options.equipment });
      const { errors } = validateRules(next);
      if (errors.length) reason = `${errors.length === 1 ? 'an error' : `${errors.length} errors`}: ${errors.slice(0, 3).map((e) => `${e.where}: ${e.message}`).join('; ')}`;
    }
    if (reason || !next) {
      off.push({ option: o, reason });
      present.delete(o.id);
      continue;
    }
    options = next;
    on.push(o);
  }
  return { options, on, off };
}

// Each built-in ruleset as built, before any option.
const BASE = new Map(RULESETS.map((r) => [r.id, r.options]));
let current: Record<string, RuleOption[]> = {};

// The options on for a ruleset now (Rules tab, sheets).
export function optionsOn(rulesetId: string): RuleOption[] {
  return current[rulesetId] ?? [];
}

// Turns on the options a campaign enables (its lockfile's module ids), or none (null: no campaign), rebuilding each
// built-in ruleset they change. Returns the ones left off, with the reason, for a notice.
export function useRuleOptions(enabled: string[] | null): Applied['off'] {
  const off: Applied['off'] = [];
  const next: Record<string, RuleOption[]> = {};
  for (const [id, base] of BASE) {
    const a = applyOptions(base, moduleChain(id), enabled ?? []);
    for (const x of a.off) if (!off.some((y) => y.option.id === x.option.id)) off.push(x);
    if (a.on.length) next[id] = a.on;
    const i = RULESETS.findIndex((r) => r.id === id);
    const was = current[id] ?? [];
    if (i >= 0 && (a.on.length || was.length) && a.on.map((o) => o.id).join() !== was.map((o) => o.id).join()) RULESETS[i] = new Ruleset(a.options);
  }
  current = next;
  return off;
}
