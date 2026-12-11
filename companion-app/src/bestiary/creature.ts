// Creatures the referee runs: monsters, NPCs and beasts, built from a template and then
// replaced or adjusted (modules/CREATURES_FORMAT.md, section 4). A creature taken into
// play is a copy: its stats are resolved once and its hit points rolled per member, so
// later changes to the bestiary or the module never touch a fight in progress.

import { roll, rollDie, describe as describeRoll, type Rng } from '../lib/dice';
import type { LogEntry } from '../lib/checks';
import { BESTIARY, levelOf, rollHp, type AbilityKey, type Monster, type SaveKind, type WithRef } from './bestiary';
import { ABILITIES, ATTITUDES, DEFAULT_RULES, primesOf, rulesFor, type RetinueKind, type Ruleset } from '../rules/rules';
import { FORMAT, readSheet, type Follower, type SheetData } from '../lib/sheet';
import { saveThreshold, type Character } from '../lib/character';

// The rules' saves, one per ability (rules.json abilities' "save"), by lower-case name ("death").
export function saveKinds(rules: Ruleset): SaveKind[] {
  return rules.abilities.map((a) => a.save.toLowerCase() as SaveKind);
}
// The ability each save is made with, for characters and classed NPCs (E9 p. 10).
export function saveAbility(rules: Ruleset, kind: SaveKind): AbilityKey | undefined {
  return rules.abilities.find((a) => a.save.toLowerCase() === kind)?.id;
}
export const ABILITY_KEYS: AbilityKey[] = ['con', 'str', 'dex', 'int', 'wis', 'cha'];
// Calls and nested templates share the procedures' depth limit (EVENTS_FORMAT.md section 3).
export const MAX_DEPTH = 6;

export interface Attack {
  name: string;
  // A dice expression in d6 terms ("2d6+3", "d6÷2", "1"), or '' when the book gives none.
  damage: string;
  // Whatever else the book says about it: damage type, reach, "x2".
  note: string;
}

// A creature's stats once its template is resolved, for one ruleset.
export interface CreatureStats {
  name: string;
  kind: string;
  ref?: string;
  page?: number;
  level: number;
  size: string;
  movement: string;
  armor: string;
  // Hit points as a formula ("(3d6+6)x2", "per hd"), a number, or "per level" for a
  // classed NPC (level d6, plus Con and the class's hit die bonus per level).
  hp: string;
  hitDieBonus?: number;
  // "abilities": saves the book doesn't give come from ability + level, as for characters.
  saveFrom?: 'abilities';
  // For classed NPCs.
  classId?: string;
  origin?: string;
  attacks: Attack[];
  saves: Partial<Record<SaveKind, number>>;
  abilities: Record<AbilityKey, number>;
  // Talents the creature is trained in, rolled with one threshold.
  talents: string[];
  // Set by the template or the referee; otherwise the ruleset's NPC table gives it by level.
  talentThreshold?: number;
  // The book's reaction line ("1-2 fearful, 3-5 wary, 6 aggressive").
  behavior?: string;
  special: string[];
  summary: string;
}

// "Start with X, then replace or adjust as follows."
export interface CreatureTemplate {
  from: string;
  // For "pc": the id of the NPC's full character sheet.
  sheet?: string;
  replace?: Record<string, unknown>;
  adjust?: Record<string, unknown>;
}

export interface TemplateSources {
  // A bestiary entry by reference, e.g. "mm:wolf-mastiff".
  bestiary?: (ref: string) => WithRef<Monster> | undefined;
  // Another creature's template by id, for variants.
  creature?: (id: string) => CreatureTemplate | undefined;
  // The campaign's ruleset, for "npc" templates.
  rules?: Ruleset;
  // A full character sheet's stats by id, for "pc" templates.
  sheet?: (id: string) => CreatureStats | undefined;
  rng?: Rng;
}

const DEFAULT_SOURCES: TemplateSources = { bestiary: (ref) => BESTIARY.get(ref) };

export function zeroAbilityAdjustments(): Record<AbilityKey, number> {
  return { con: 0, str: 0, dex: 0, int: 0, wis: 0, cha: 0 };
}

export function blankStats(): CreatureStats {
  return {
    name: 'New creature', kind: 'monster', level: 1, size: 'Medium', movement: 'Normal', armor: '0', hp: '1d6',
    attacks: [], saves: {}, abilities: zeroAbilityAdjustments(), talents: [], special: [], summary: ''
  };
}

// The book's attack line as separate attacks: "bite (2d6+3 piercing), claws (3d6+3 sunder) x2".
export function parseAttacks(text: string): Attack[] {
  if (!text.trim() || /^as mortal$/i.test(text.trim())) return [];
  return splitTop(text).map((part) => {
    const p = part.trim();
    const paren = p.match(/^([^(]*)\((.*)\)(.*)$/);
    const head = paren ? paren[1] : p;
    const dice = p.match(DICE)?.[0] ?? '';
    const bare = !dice && paren ? (paren[2].trim().match(/^(\d+)$/)?.[1] ?? '') : '';
    const damage = (dice || bare).replace(/\s+/g, '');
    const name = head.replace(dice, '').replace(/\s+/g, ' ').trim() || 'Attack';
    const rest = paren ? `${paren[2].replace(dice, '').replace(bare ? /^\s*\d+\s*$/ : /$^/, '')} ${paren[3]}` : '';
    return { name, damage, note: rest.replace(/\s+/g, ' ').trim() };
  });
}

const DICE = /\d*d6(?:\s*[+-]\s*\d+)?(?:\s*÷\s*\d+)?/i;

// Splits on commas and semicolons that aren't inside brackets.
function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.filter((s) => s.trim());
}

// A bestiary entry as stats to build on.
export function monsterStats(m: WithRef<Monster>): CreatureStats {
  const special = [m.abilities, m.feat].filter((s): s is string => !!s);
  return {
    name: m.name,
    kind: m.kind,
    ref: m.ref,
    page: m.page,
    level: levelOf(m) ?? 1,
    size: m.size,
    movement: m.movement,
    armor: m.armor,
    hp: m.hp,
    attacks: parseAttacks(m.attacks),
    saves: { ...(m.saves ?? {}) },
    abilities: { ...zeroAbilityAdjustments(), ...(m.adjustments ?? {}) },
    talents: [],
    ...(m.behavior ? { behavior: m.behavior } : {}),
    special,
    summary: m.summary
  };
}

export class TemplateError extends Error {}

// Resolves "from", then applies "replace", then "adjust".
export function resolveTemplate(t: CreatureTemplate, sources: TemplateSources = DEFAULT_SOURCES, depth = 0): CreatureStats {
  if (depth >= MAX_DEPTH) throw new TemplateError(`Templates nest deeper than ${MAX_DEPTH} at "${t.from}"`);
  const base = baseStats(t, sources, depth);
  if (t.replace) applyReplace(base, t.replace);
  if (t.adjust) applyAdjust(base as unknown as Record<string, unknown>, t.adjust, '');
  return base;
}

function baseStats(t: CreatureTemplate, sources: TemplateSources, depth: number): CreatureStats {
  const from = t.from;
  if (!from || from === 'blank') return blankStats();
  if (from === 'pc') {
    const s = t.sheet ? sources.sheet?.(t.sheet) : undefined;
    if (!s) throw new TemplateError(`No character sheet "${t.sheet ?? ''}" for this NPC`);
    return s;
  }
  if (from === 'npc' || from.startsWith('npc:')) {
    if (!sources.rules) throw new TemplateError('NPC templates need the campaign\'s rules');
    return npcStats(sources.rules, from.slice(4) || undefined, sources.rng);
  }
  if (from.includes(':')) {
    const m = (sources.bestiary ?? DEFAULT_SOURCES.bestiary!)(from);
    if (!m) throw new TemplateError(`No bestiary entry "${from}"`);
    return monsterStats(m);
  }
  const other = sources.creature?.(from);
  if (!other) throw new TemplateError(`No creature "${from}"`);
  return resolveTemplate(other, sources, depth + 1);
}

// Overwrites fields outright. Keys may be dotted ("saves.fear").
export function applyReplace(stats: CreatureStats, replace: Record<string, unknown>) {
  for (const [key, value] of Object.entries(replace)) {
    const path = key.split('.');
    let target = stats as unknown as Record<string, unknown>;
    for (const p of path.slice(0, -1)) {
      if (typeof target[p] !== 'object' || target[p] === null) target[p] = {};
      target = target[p] as Record<string, unknown>;
    }
    const last = path[path.length - 1];
    target[last] = last === 'attacks' && Array.isArray(value) ? value.map(toAttack) : structuredClone(value);
  }
}

function toAttack(a: unknown): Attack {
  if (typeof a === 'string') return parseAttacks(a)[0] ?? { name: a, damage: '', note: '' };
  const o = (a ?? {}) as Partial<Attack>;
  return { name: String(o.name ?? 'Attack'), damage: String(o.damage ?? ''), note: String(o.note ?? '') };
}

// Changes fields relative to the template: numbers add, objects recurse, and lists take
// {"add": [...], "remove": [...]} (attacks match by name, other lists by value).
export function applyAdjust(target: Record<string, unknown>, adjust: Record<string, unknown>, at: string) {
  for (const [key, change] of Object.entries(adjust)) {
    const where = at ? `${at}.${key}` : key;
    const cur = target[key];
    if (typeof change === 'number') {
      if (cur === undefined || typeof cur === 'number') target[key] = (cur ?? 0) + change;
      else throw new TemplateError(`Can't add a number to "${where}"`);
    } else if (change && typeof change === 'object' && !Array.isArray(change) && ('add' in change || 'remove' in change) && (Array.isArray(cur) || cur === undefined)) {
      const ops = change as { add?: unknown[]; remove?: unknown[] };
      const isAttacks = key === 'attacks';
      const keyOf = (x: unknown) => (isAttacks ? String((x as Attack).name ?? x).toLowerCase() : JSON.stringify(x));
      const removing = new Set((ops.remove ?? []).map((x) => (isAttacks ? String(x).toLowerCase() : JSON.stringify(x))));
      const list = ((cur as unknown[]) ?? []).filter((x) => !removing.has(keyOf(x)));
      for (const x of ops.add ?? []) list.push(isAttacks ? toAttack(x) : structuredClone(x));
      target[key] = list;
    } else if (change && typeof change === 'object' && !Array.isArray(change)) {
      if (cur !== undefined && (typeof cur !== 'object' || cur === null || Array.isArray(cur))) throw new TemplateError(`"${where}" isn't a group of values`);
      const obj = (cur as Record<string, unknown>) ?? {};
      applyAdjust(obj, change as Record<string, unknown>, where);
      target[key] = obj;
    } else {
      throw new TemplateError(`Can't adjust "${where}"; use replace`);
    }
  }
}

// ---- Creatures in play ----

export type CreatureKind = 'monster' | 'npc' | 'beast';

export interface Creature {
  id: string;
  name: string;
  kind: CreatureKind;
  owner: 'referee';
  // How it was made, so a later version can rebuild it.
  template: CreatureTemplate;
  stats: CreatureStats;
  // A troupe is one creature with a count; each member has its own hit points.
  hp: number[];
  hpMax: number[];
  attitude: string;
  notes: string;
}

// Hit points for one member: the printed formula, or "per level": a hit die per level (the rules' die and their
// "hitbonus" formula, E9 d6 + Con + class bonus) for classed people.
export function rollMemberHp(stats: CreatureStats, rules: Ruleset, rng: Rng = Math.random): number {
  const f = stats.hp.trim();
  if (f === 'per level') {
    const lvl = Math.max(1, Math.floor(stats.level));
    const per = rules.named('hitbonus', { ...stats.abilities, level: lvl, hitdiebonus: stats.hitDieBonus ?? 0 });
    return Math.max(1, roll(`${lvl}${rules.mechanics.hitDie ?? 'd6'}`, rng).total + lvl * per);
  }
  if (/^\d+$/.test(f)) return Math.max(1, Number(f));
  if (/\dd\d|^d\d/i.test(f)) return rollHp(f, rng);
  return rollHp(`${Math.max(1, Math.round(stats.level))}d6`, rng);
}

export function newCreature(template: CreatureTemplate, count = 1, sources: TemplateSources = DEFAULT_SOURCES, rng: Rng = Math.random): Creature {
  const stats = resolveTemplate(template, sources);
  const n = Math.max(1, Math.min(99, Math.floor(count)));
  // The campaign's rules, or the app's default ones when the caller gives none.
  const rules = sources.rules ?? rulesFor(DEFAULT_RULES);
  const hpMax = Array.from({ length: n }, () => rollMemberHp(stats, rules, rng));
  // The rules say which bestiary kinds are people (NPCs) and which can be beast companions.
  const of = (kinds: string[] | undefined) => (kinds ?? []).includes(stats.kind);
  const kind: CreatureKind = of(rules.bestiary.people?.kinds) ? 'npc' : of(rules.bestiary.companions?.kinds) ? 'beast' : 'monster';
  return { id: crypto.randomUUID(), name: stats.name, kind, owner: 'referee', template: structuredClone(template), stats, hp: [...hpMax], hpMax, attitude: ATTITUDES[Math.floor((ATTITUDES.length - 1) / 2)], notes: '' };
}

// Rolls one damage expression; "÷2" halves the total, rounding down, at least 1.
export function damageRollEntry(who: string, attack: Attack, rng: Rng = Math.random): LogEntry {
  const m = attack.damage.match(/^(.*?)(?:÷(\d+))?$/)!;
  const r = roll(m[1], rng);
  const div = m[2] ? Number(m[2]) : 1;
  const total = div > 1 ? Math.max(1, Math.floor(r.total / div)) : r.total;
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    who,
    label: `${attack.name} damage${attack.note ? ` (${attack.note})` : ''}`,
    detail: `${attack.damage}: ${describeRoll(r)}${div > 1 ? ` ÷ ${div} → ${total}` : ''}`,
    total,
    dice: r.groups.flatMap((g) => g.rolls.map((value, i) => ({ sides: g.sides, value, kept: g.kept[i] })))
  };
}

// The book's behaviour line as bands: "1-2 fearful, 3-5 wary, 6 aggressive".
export function reactionBands(behavior: string): { lo: number; hi: number; result: string }[] {
  return [...behavior.matchAll(/(\d)(?:\s*-\s*(\d))?\s+([a-z][a-z ]*?)(?=,|$)/gi)].map((m) => ({ lo: Number(m[1]), hi: Number(m[2] ?? m[1]), result: m[3].trim() }));
}

export function reactionEntry(who: string, behavior: string, rng: Rng = Math.random): LogEntry {
  const value = rollDie(6, rng);
  const band = reactionBands(behavior).find((b) => value >= b.lo && value <= b.hi);
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    who,
    label: `Reaction: ${band?.result ?? 'see notes'}`,
    detail: `D6: ${value} (${behavior})`,
    total: value,
    dice: [{ sides: 6, value, kept: true }]
  };
}

// ---- NPCs ----

// A save's target: the book's number, or ability + level for classed NPCs.
export function saveTarget(stats: CreatureStats, kind: SaveKind, rules: Ruleset): number | undefined {
  const given = stats.saves[kind];
  if (given !== undefined) return rules.statThrow(given);
  if (stats.saveFrom !== 'abilities') return undefined;
  const a = saveAbility(rules, kind);
  return a ? rules.throw((stats.abilities[a] ?? 0) + Math.floor(stats.level)) : undefined;
}

// "npc:<class>" or "npc" (rolled on the ruleset's quick NPC table): a level 1 classed
// person (the quick NPC table's listed abilities at +1). Replace "level" and adjust "abilities" to make them more.
export function npcStats(rules: Ruleset, classId?: string, rng: Rng = Math.random): CreatureStats {
  let cls, origin: string | undefined, primes: AbilityKey[];
  if (classId) {
    if (!rules.hasClass(classId)) throw new TemplateError(`${rules.name} has no class "${classId}"`);
    cls = rules.getClass(classId as never);
    primes = primesOf(cls);
  } else {
    const row = rules.rollQuickNpc((sides) => rollDie(sides, rng));
    cls = rules.getClass(row.classId);
    origin = row.origin;
    primes = row.primes;
  }
  const abilities = zeroAbilityAdjustments();
  for (const p of primes) abilities[p] = 1;
  const originName = origin ? rules.getOrigin(origin as never).name : '';
  return {
    ...blankStats(),
    name: originName ? `${originName} ${cls.name}` : cls.name,
    // What the rules' bestiary calls people (E9 "mortal").
    kind: rules.bestiary.people?.kinds?.[0] ?? '',
    level: 1,
    hp: 'per level',
    hitDieBonus: cls.hitDieBonus,
    saveFrom: 'abilities',
    classId: cls.id,
    ...(origin ? { origin } : {}),
    abilities,
    attacks: [{ name: 'Weapon', damage: 'd6', note: '' }],
    summary: `${cls.name}${originName ? `, ${originName}` : ''}. Primes at +1.`
  };
}

// A full-sheet NPC's stats, for the list and for moving it about.
export function sheetStats(c: Character): CreatureStats {
  const saves = Object.fromEntries(
    saveKinds(c.rules).map((k) => [k, saveThreshold(c, saveAbility(c.rules, k)!)])
  ) as Record<SaveKind, number>;
  let className: string = c.classId;
  try { className = c.rules.getClass(c.classId).name; } catch { /* unknown class */ }
  return {
    ...blankStats(),
    name: c.name,
    kind: c.rules.bestiary.people?.kinds?.[0] ?? '',
    level: c.level,
    hp: String(c.hpMax),
    saves,
    classId: c.classId,
    origin: c.origin,
    abilities: { ...c.abilities },
    summary: `${className} ${c.level}`
  };
}

// A level 1 character sheet for an NPC the referee runs, from the quick NPC table.
export function rollNpcSheet(rules: Ruleset, campaign: string, rng: Rng = Math.random): SheetData {
  const row = rules.rollQuickNpc((sides) => rollDie(sides, rng));
  const abilities: Record<string, unknown> = {};
  for (const a of ABILITIES) abilities[a.id] = row.primes.includes(a.id) ? 1 : 0;
  return readSheet({
    format: FORMAT,
    rules: rules.id,
    ...(campaign ? { campaign } : {}),
    owner: 'referee',
    name: `${rules.getOrigin(row.origin).name} ${rules.getClass(row.classId).name}`,
    origin: row.origin,
    class: { name: row.classId, xp: 0, levelups: [{}] },
    abilities,
    inventory: {},
    followers: [],
    notes: ''
  });
}

// One member of a creature, as a follower or beast companion in a character's retinue. An attitude the rules'
// table doesn't name becomes its middle row (E9 Indifferent). A companion creature joins the rules' retinue kind
// taken from the companions (MM beast), anyone else their first kind counted by level.
export function creatureFollower(c: Creature, member = 0, attitudes: string[] = ATTITUDES, kinds: RetinueKind[] = rulesFor(DEFAULT_RULES).retinueKinds): Follower {
  const s = c.stats;
  const lvl = Math.max(0, Math.floor(s.level));
  return {
    id: c.hp.length > 1 ? crypto.randomUUID() : c.id,
    name: c.hp.length > 1 ? `${c.name} ${member + 1}` : c.name,
    kind: (c.kind === 'beast' ? kinds.find((k) => k.from === 'companions') : undefined)?.id ?? kinds.find((k) => k.by !== 'hd')?.id ?? kinds[0]?.id ?? '',
    ...(s.ref ? { ref: s.ref } : {}),
    ...(s.classId ? { classId: s.classId as never } : {}),
    ...(s.origin ? { origin: s.origin as never } : {}),
    level: lvl,
    abilities: { ...s.abilities },
    hitDice: Math.max(1, lvl),
    hpMax: c.hpMax[member],
    hp: c.hp[member],
    attitude: (attitudes.includes(c.attitude) ? c.attitude : attitudes[Math.floor((attitudes.length - 1) / 2)]) as Follower['attitude'],
    traits: [],
    wage: '',
    notes: c.notes
  };
}
