// The root rules modules Scribe offers in step 1, from modules/*-core/module.json (hexmarch-rules/1), the same
// manifests the Companion is built with. Each module, and each option inside one, is a choice, unless it says
// "private": true. A private module's own rules are hidden but its options stay offered unless they are private too.
//
// Optional rules (Heph 2026-12-09) are option modules: "kind": "option" (a core is "rules", campaign content
// "setting"), "extends": "<core module id>", no ruleset of their own, and "requires" and "conflicts" lines. Once a
// core is picked, Scribe offers every option module that extends it, or a module it builds on, as a checkbox; the campaign requires the ones checked, so they land in its lockfile right
// after the core, which is the order the Companion layers them in.

import { satisfies } from '../../../engine';

export interface RootChoice {
  module: string;
  option: string; // '' for the module's own rules
  ruleset: string;
  title: string;
  version: string;
}

type Raw = {
  format?: string;
  kind?: string;
  id?: string;
  title?: string;
  version?: string;
  ruleset?: string;
  private?: boolean;
  extends?: string;
  requires?: Record<string, string>;
  conflicts?: Record<string, string>;
  options?: { id?: string; title?: string; ruleset?: string; private?: boolean }[];
};

export function rootChoices(list: Raw[]): RootChoice[] {
  const out: RootChoice[] = [];
  for (const m of list) {
    if (!m?.id || !m.version || m.kind !== 'rules') continue;
    if (m.ruleset && m.private !== true) out.push({ module: m.id, option: '', ruleset: m.ruleset, title: m.title ?? m.id, version: m.version });
    for (const o of m.options ?? []) {
      if (o.id && o.ruleset && o.private !== true) out.push({ module: m.id, option: o.id, ruleset: o.ruleset, title: o.title ?? `${m.title} (${o.id})`, version: m.version });
    }
  }
  return out;
}

export interface OptionChoice {
  id: string;
  title: string;
  version: string;
  requires: Record<string, string>;
  conflicts: Record<string, string>;
}

const ranges = (v: unknown): Record<string, string> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};

// The option modules that extend the picked core or a module it builds on, in title order.
export function optionChoices(list: Raw[], core: RootChoice): OptionChoice[] {
  const chain = coreChain(list, core);
  return list
    .filter((m) => m?.id && m.version && m.kind === 'option' && !!m.extends && chain.has(m.extends) && m.private !== true)
    .map((m) => ({ id: m.id!, title: m.title ?? m.id!, version: m.version!, requires: ranges(m.requires), conflicts: ranges(m.conflicts) }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

// One requires: or conflicts: line as the tooltip shows it: green when it is fulfilled, red when it isn't.
export interface Line {
  id: string;
  title: string;
  range: string;
  met: boolean;
}
export interface OptionStatus {
  requires: Line[];
  conflicts: Line[];
  // Greyed out: a checked module conflicts with it (either way round), or an option module it requires isn't checked.
  blocked: boolean;
}

// What the campaign has besides the options: the core and every rules module the core builds on.
function coreChain(list: Raw[], core: RootChoice): Map<string, string> {
  const out = new Map<string, string>([[core.module, core.version]]);
  let at = list.find((m) => m.id === core.module);
  while (at?.extends && !out.has(at.extends)) {
    const next = list.find((m) => m.id === at!.extends);
    if (!next?.version) break;
    out.set(next.id!, next.version);
    at = next;
  }
  return out;
}

export function optionStatus(o: OptionChoice, checked: string[], core: RootChoice, offered: OptionChoice[], list: Raw[] = RULES_MANIFESTS): OptionStatus {
  const have = coreChain(list, core);
  for (const c of offered) if (checked.includes(c.id)) have.set(c.id, c.version);
  const title = (id: string) => offered.find((c) => c.id === id)?.title ?? list.find((m) => m.id === id)?.title ?? id;
  const requires = Object.entries(o.requires).map(([id, range]) => ({ id, title: title(id), range, met: have.has(id) && satisfies(have.get(id)!, range) }));
  const clash = (id: string, range: string) => id !== o.id && have.has(id) && satisfies(have.get(id)!, range);
  const conflicts = Object.entries(o.conflicts).map(([id, range]) => ({ id, title: title(id), range, met: !clash(id, range) }));
  // a checked option that names this one in its own conflicts: line blocks it too
  for (const c of offered) {
    if (c.id === o.id || !checked.includes(c.id) || o.conflicts[c.id]) continue;
    const r = c.conflicts[o.id];
    if (r && satisfies(o.version, r)) conflicts.push({ id: c.id, title: c.title, range: r, met: false });
  }
  const optionIds = new Set(offered.map((c) => c.id));
  // a required module that is neither the core's nor an offered option is for the resolver to find (Build says if it can't)
  const blocked = conflicts.some((l) => !l.met) || requires.some((l) => !l.met && (optionIds.has(l.id) || have.has(l.id)));
  return { requires, conflicts, blocked };
}

// The checked options that can stay checked: those still offered for this core, without any that a change has
// left blocked, e.g. one whose required option was just unchecked.
export function settleOptions(checked: string[], core: RootChoice | null, offered: OptionChoice[], list: Raw[] = RULES_MANIFESTS): string[] {
  if (!core) return [];
  let keep = checked.filter((id) => offered.some((o) => o.id === id));
  // drop the last-checked blocked option and look again, so of two that clash the one checked first stays
  for (;;) {
    let i = keep.length - 1;
    while (i >= 0 && !optionStatus(offered.find((o) => o.id === keep[i])!, keep.filter((_, j) => j !== i), core, offered, list).blocked) i--;
    if (i < 0) return keep;
    keep = keep.filter((_, j) => j !== i);
  }
}

// Every rules manifest the app is built with: the cores ("rules") and option modules ("option"), from modules/<id>/module.json.
const manifests = import.meta.glob<Raw>('../../../modules/*/module.json', { eager: true, import: 'default' });
export const RULES_MANIFESTS: Raw[] = Object.values(manifests).filter((m) => m?.kind === 'rules' || m?.kind === 'option');
export const ROOTS: RootChoice[] = rootChoices(RULES_MANIFESTS);
