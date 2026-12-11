// The character sheet: what gets saved and exported. Its data is a chronicle of how
// the character was made and what each level added, plus what a player writes on a
// paper sheet over time (XP, inventory, retinue, notes). Nothing derived from the
// rules is stored; the CharacterSheet class computes the permanent values
// (sheet.hp() is max HP, sheet.con() is permanent Con). The live Character in
// character.ts adds current HP and temporary boosts or debuffs on top.

import { roll, rollDie, type Rng } from './dice';
import { ensureHoldings, holdersOf, resourcesOf, type Holding, type Holdings } from './resources';
import { kindLevels, nextTrack, tracks } from './dualclass';
import {
  type Enchantment, armorStats, bookEntries, compactArmor, compactItem, compactWeapon, defaultLoadout, eitherGrip, itemId, matchesRef, newArmor, newItem, newWeapon, parseKit,
  weaponStats, setArmorWorn, setHands, type ArmorItem, type CarriedItem, type Equipped, type WeaponItem
} from './gear';
import { DAMAGE_TYPES, isBuiltIn, RARITIES, entryRarities, fixedRarity, magicLevel, magicLevels, resolveMagic, resolveItem, type MagicEntry, type MagicSystem, type Rarity } from '../equipment/equipment';
import {
  ABILITIES, DEFAULT_RULES, TALENTS, findRules, normalizeRulesId, rulesFor, scheduledTraining,
  type AbilityId, type Attitude, type CharacterClass, type LevelStep, type ClassId, type OriginId, type Ruleset, type TalentId
} from '../rules/rules';

export const FORMAT = 'hexmarch-character';
// Version 3 points items at equipment files ("ref": "mm:longsword") instead of copying
// their numbers. Version 2 made armor and weapons items with their own properties;
// version 1 had an armor rating and weapons as name, damage and melee/ranged. All load.
// Version 4 adds knowledge and writes exported files in four parts (creature-parts.ts).
// Version 5 keeps a class's lists and pools under "resources", by their rules ids, instead of
// inventory.book and inventory.prepared.
export const FORMAT_VERSION = 6;

// Something one creature knows, dated by the session it was learned in (WORKFLOWS.md, "Knowledge
// per creature"). It points into a module by id: a 100-ft hex, a place slug or a handout, or is a note.
export interface KnowledgeEntry {
  session?: number;
  module?: string;
  hex?: string;
  place?: string;
  handout?: string;
  // A creature heard of or met (its id in the campaign: a sheet, a creature or a module creature), and the name the
  // character knows it by. "rumour": true when only heard of (Companion player mode lists these).
  creature?: string;
  name?: string;
  // How it was learned ("scouted alone", "told by the abbot").
  how?: string;
  note?: string;
  // Fog of war (Atlas 0.5.17): the hex has been searched, which shows its hidden sites; or it is only a rumour.
  explored?: true;
  rumour?: true;
}

// Changes are tallies keyed by what they change: "agility": 1 improves Agility one
// step (5+ to 4+), "agility": -1 worsens it, "hp": 3 adds hit points. A talent's
// threshold is 5 minus the sum of its tallies; max HP is the sum of the "hp" tallies.
// Usually 1 or -1; a combined class trained twice in one talent at one level records 2.
export type Tally = number;

export type AbilityEntry = { score: number } & Partial<Record<TalentId, Tally>>;

// class: which class gained the level once dual-classed (the second's id, or the first's after they alternate);
// catchup: a second-class level before it caught up (no hit die). Both left out for everyone else.
export type LevelupEntry = { level: number; hp: number; feat?: string; class?: ClassId; catchup?: true } & Partial<Record<TalentId, Tally>>;

export type Abilities = Record<AbilityId, number>;

export type { ArmorItem, WeaponItem, CarriedItem, Equipped };

// An entry in a spellbook, prayer book, craftbook or a druid's known glamours. `ref`
// points at the equipment file ("mm:fireball"); `magic` is its name, or anything written
// in. `circle` is the circle, or the rarity (1 common to 4 legendary) for dweomers.
export interface BookEntry {
  ref?: string;
  magic: string;
  circle: number;
}

// A physical preparation: a prayer strip, talisman, dweomer or prepared spell. A pool that prepares by tag
// (rules "prepares": "tag") keeps the tag instead of an entry, and `magic` shows it.
export interface Preparation {
  ref?: string;
  tag?: string;
  magic: string;
  circle: number;
  spent: boolean;
  // The entry's choice it was prepared with (equipment "choices": Elemental Ray as Scorching Ray).
  choice?: string;
}

export interface Follower {
  id: string;
  name: string;
  // Its retinue kind's id (rules.json "retinue".kinds: E9 follower, MM beast).
  kind: string;
  // A beast taken from the bestiary, e.g. "mm:wolf-mastiff"; its name and level come from there.
  ref?: string;
  classId?: ClassId;
  origin?: OriginId;
  level: number;
  abilities: Abilities;
  hitDice: number;
  hpMax: number;
  hp: number;
  attitude: Attitude;
  traits: string[];
  wage: string;
  notes: string;
}

export interface SheetData {
  format: typeof FORMAT;
  version: number;
  // Which ruleset built the character: "mm" (Materia Mundi) or "e9".
  rules: string;
  // The campaign the character was made for (its id), if any; see campaign.ts.
  campaign?: string;
  // "referee" for an NPC the referee runs with a full sheet; it stays out of the party.
  owner?: 'referee';
  // Marked dead by its player or the referee; the campaign state carries it so the referee's history can say so.
  dead?: true;
  id: string;
  name: string;
  // An image: a data: URL (resized on the device) or an https:// link. Empty for none.
  portrait: string;
  origin: OriginId;
  // What kind of that origin ("Owl faun", "Stone-troll"), and a pucca's animal form.
  subtype?: string;
  form?: string;
  class: {
    // A dual-classed character's is "<first>+<second>" (see dualclass.ts).
    name: ClassId;
    xp: number;
    levelups: LevelupEntry[];
    // The class taken during play, when dual-classed.
    second?: ClassId;
  };
  // By the rules' ability ids: a bare score, or a score with the skill steps trained under it.
  abilities: Record<AbilityId, number | AbilityEntry>;
  inventory: {
    armor: ArmorItem[];
    weapons: WeaponItem[];
    items: CarriedItem[];
    // What fills each of the rules' slots (rules.json "slots": hands, armor, worn magic items), by slot id: the id of
    // a carried weapon, armor or item.
    equipped: Equipped;
  };
  // Attributes picked or written that the rules don't derive, by id (a priest's domain of faith: "Life").
  attributes?: Record<string, string | number | boolean>;
  // What the character holds of each of its class's lists and pools (rules "resources"), by their ids: a
  // spellbook's entries, prepared spells, a counter's uses (CHARACTER_MODEL 4.6). Exported with the gear.
  resources: Holdings;
  followers: Follower[];
  // What this character knows, oldest first.
  knowledge: KnowledgeEntry[];
  notes: string;
}

export function readKnowledge(v: unknown): KnowledgeEntry[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((r) => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    const e: KnowledgeEntry = {};
    if (Number.isInteger(o.session) && (o.session as number) >= 0) e.session = o.session as number;
    for (const k of ['module', 'hex', 'place', 'handout', 'creature', 'name', 'how', 'note'] as const) {
      if (typeof o[k] === 'string' && (o[k] as string).trim()) e[k] = (o[k] as string).trim();
    }
    if (o.explored === true) e.explored = true;
    if (o.rumour === true) e.rumour = true;
    return e.hex || e.place || e.handout || e.creature || e.note ? [e] : [];
  });
}

// Knowledge the Atlas adds (party travel, the referee's fog brush): new entries are appended, an entry for the same
// module and hex or place is updated (explored sticks; a rumour gives way to the real thing), and hexes in `remove` are forgotten.
export function mergeKnowledge(list: KnowledgeEntry[], add: KnowledgeEntry[], remove: string[] = []): KnowledgeEntry[] {
  const out = list.filter((e) => !(e.hex && remove.includes(e.hex))).map((e) => ({ ...e }));
  for (const a of readKnowledge(add)) {
    const o = out.find((e) => e.module === a.module && ((a.hex && e.hex === a.hex) || (a.place && e.place === a.place) || (a.creature && e.creature === a.creature)));
    if (!o) out.push(a);
    else {
      if (a.explored) o.explored = true;
      if (!a.rumour && o.rumour) {
        delete o.rumour;
        if (a.name) o.name = a.name;
      }
    }
  }
  return out;
}

// How the sheet records the rules' skills (their creation "spread" step, E9 p. 9): each skill starts at `base`, and
// its tallies sit under the ability it belongs to (`by`) and in level-up entries. An ability with no skills is a bare
// score. `range` holds a threshold in (E9 2+ to 6+).
export function skillSpec(rules: Ruleset) {
  const step = rules.creation.find((x) => x.do === 'spread');
  const group = step?.group ? rules.attributeGroup(step.group) : undefined;
  const by = step?.spread?.by ?? '';
  const items = group?.items ?? [];
  return {
    base: step?.spread?.base ?? 0,
    by,
    items,
    ids: new Set(items.map((t) => t.id)),
    owners: new Set(items.map((t) => String(t[by]))),
    range: group?.range ?? [-Infinity, Infinity]
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

export function zeroAbilities(): Abilities {
  return Object.fromEntries(ABILITIES.map((a) => [a.id, 0]));
}

export function abilityScore(data: SheetData, a: AbilityId): number {
  const v = data.abilities[a];
  return typeof v === 'number' ? v : v?.score ?? 0;
}

// Talent tallies in an ability or level-up entry.
export function tallies(entry: object | number | undefined, ids: Set<string> = skillSpec(rulesFor(DEFAULT_RULES)).ids): [TalentId, number][] {
  return Object.entries(typeof entry === 'object' ? entry : {}).filter(([k, v]) => ids.has(k) && typeof v === 'number') as [TalentId, number][];
}

export interface LevelRecord {
  level: number;
  hp: number;
  training: TalentId[];
  feat?: string;
}

// Permanent values, read from the chronicle. Recreated whenever the data changes.
export class CharacterSheet {
  constructor(readonly data: SheetData) {}

  get id() {
    return this.data.id;
  }
  get classId(): ClassId {
    return this.data.class.name;
  }

  rules(): Ruleset {
    return rulesFor(this.data.rules);
  }

  // The highest class level (dual-classing: saves and hit dice follow it, Heph 2026-12-09).
  level(): number {
    return tracks(this.data).level;
  }

  // Max HP: the sum of the "hp" tallies.
  hp(): number {
    return Math.max(1, this.data.class.levelups.reduce((s, l) => s + l.hp, 0));
  }

  ability(a: AbilityId): number {
    return abilityScore(this.data, a);
  }
  abilities(): Abilities {
    return Object.fromEntries(this.rules().abilities.map((a) => [a.id, this.ability(a.id)])) as Abilities;
  }

  // Threshold from creation adjustments only: the rules' base minus the tallies under its ability.
  talentStart(t: TalentId): number {
    const spec = skillSpec(this.rules());
    let v = spec.base;
    for (const a of spec.owners) for (const [id, n] of tallies(this.data.abilities[a], spec.ids)) if (id === t) v -= n;
    return v;
  }

  // Threshold after training: minus every tally for this skill, held in the skills' range.
  talent(t: TalentId): number {
    const spec = skillSpec(this.rules());
    let v = this.talentStart(t);
    for (const l of this.data.class.levelups) for (const [id, n] of tallies(l, spec.ids)) if (id === t) v -= n;
    return Math.min(spec.range[1], Math.max(spec.range[0], v));
  }

  talents(): Record<TalentId, number> {
    return Object.fromEntries(skillSpec(this.rules()).items.map((t) => [t.id, this.talent(t.id)])) as Record<TalentId, number>;
  }

  save(a: AbilityId): number {
    return this.rules().throw(this.ability(a) + this.level());
  }

  levels(): LevelRecord[] {
    return this.data.class.levelups.map((l) => ({
      level: l.level,
      hp: l.hp,
      training: tallies(l, skillSpec(this.rules()).ids).flatMap(([t, n]) => Array<TalentId>(Math.max(0, n)).fill(t)),
      feat: l.feat
    }));
  }

  toJSON(): SheetData {
    return this.data;
  }
}

export interface DraftCharacter {
  rules?: string;
  campaign?: string;
  name: string;
  origin: OriginId;
  // What kind of that origin ("Owl faun", "Stone-troll"), and a pucca's animal form.
  subtype?: string;
  form?: string;
  classId: ClassId;
  abilities: Abilities;
  // Starting talent thresholds after ability adjustments (6, 5 or 4).
  talentBase: Record<TalentId, number>;
  firstTraining?: TalentId;
  // From a creation "feat" step.
  firstFeat?: string;
  // From creation "procedure" steps: the entry ids each gained, by the list id they go into.
  gained?: Record<string, string[]>;
  // From creation "pick" steps: attribute values by id.
  attributes?: Record<string, string>;
}

export function createSheet(d: DraftCharacter): SheetData {
  const rules = rulesFor(d.rules ?? DEFAULT_RULES);
  const cls = rules.getClass(d.classId);
  const spec = skillSpec(rules);
  // An ability with skills records them as tallies from the base; one without is a bare score.
  const entry = (a: AbilityId): number | AbilityEntry =>
    spec.owners.has(a)
      ? {
          score: d.abilities[a] ?? 0,
          ...Object.fromEntries(
            spec.items.filter((t) => t[spec.by] === a && d.talentBase[t.id] !== spec.base).map((t) => [t.id, spec.base - d.talentBase[t.id]])
          )
        }
      : d.abilities[a] ?? 0;
  // Experts train a talent at level one too (p. 11).
  const first: LevelupEntry = { level: 1, hp: rules.startingHp(rules.me(d.classId, d.abilities, 1)) };
  // A creation train step (E9 experts, p. 11) trains a skill at level one too; the builder asks only when it applies.
  if (d.firstTraining) first[d.firstTraining] = 1;
  if (d.firstFeat?.trim()) first.feat = d.firstFeat.trim();
  const kit = parseKit(rules, cls.gear);
  const sheet: SheetData = {
    format: FORMAT,
    version: FORMAT_VERSION,
    rules: rules.id,
    ...(d.campaign ? { campaign: d.campaign } : {}),
    id: newId(),
    name: d.name.trim() || 'Unnamed',
    portrait: '',
    origin: d.origin,
    ...(d.subtype?.trim() ? { subtype: d.subtype.trim() } : {}),
    ...(d.form?.trim() ? { form: d.form.trim() } : {}),
    class: { name: d.classId, xp: 0, levelups: [first] },
    abilities: Object.fromEntries(rules.abilities.map((a) => [a.id, entry(a.id)])),
    inventory: {
      ...kit,
      equipped: defaultLoadout(rules, kit.armor, kit.weapons)
    },
    resources: ensureHoldings(cls, {}),
    ...(d.attributes && Object.keys(d.attributes).length ? { attributes: { ...d.attributes } } : {}),
    followers: [],
    knowledge: [],
    notes: ''
  };
  for (const [listId, ids] of Object.entries(d.gained ?? {})) writeGained(rules, cls, sheet, listId, ids);
  return sheet;
}

// Entries a creation procedure gained (magic ids) written into a list: a list kept in items goes into the first
// carried book (one is added if none is carried), any other into the sheet's resources. An id the catalog doesn't
// have is kept as written.
function writeGained(rules: Ruleset, cls: CharacterClass, sheet: SheetData, listId: string, ids: string[]) {
  const list = resourcesOf(cls)?.res.lists?.find((l) => l.id === listId);
  if (!list || list.all) return;
  const catalog = rules.equipment.magicOf(list.holds?.system);
  const entries: BookEntry[] = ids.map((id) => {
    const m = catalog.find((x) => x.id === id);
    if (!m) return { magic: id, circle: 1 };
    const sys = rules.magicSystem(m.system);
    return { ref: m.ref, magic: m.name, circle: magicLevel(m, sys) ?? magicLevels(m, sys)[0] ?? 1 };
  });
  if (list.in === 'item') {
    let book = holdersOf(list, sheet.inventory.items)[0];
    if (!book) {
      const item = rules.equipment.items.find((x) => x.holds === list.id);
      if (!item) return;
      book = newItem(rules, item.name);
      sheet.inventory.items.push(book);
    }
    const have = new Set((book.entries ??= []).map((e) => e.ref ?? e.magic));
    for (const e of entries) if (!have.has(e.ref ?? e.magic)) { book.entries.push(e); have.add(e.ref ?? e.magic); }
  } else {
    const held = (sheet.resources[list.id] ??= []) as BookEntry[];
    for (const e of entries) if (!held.some((h) => (h.ref ?? h.magic) === (e.ref ?? e.magic))) held.push(e);
  }
}

// One hit die for a level: the rules' die (mechanics.hitDie) plus their "hitbonus" formula, at least 1.
export function rollHitDie(rules: Ruleset, me: Record<string, unknown>, rng: Rng = Math.random): number {
  return Math.max(1, roll(rules.mechanics.hitDie ?? 'd6', rng).total + rules.named('hitbonus', me));
}

export interface LevelUpChoice {
  training?: TalentId;
  feat?: string;
  hpRoll?: number;
  // A dual-classed character whose classes are level: which one trains ("base" or "second").
  track?: 'base' | 'second';
}

// What a level-up is: which class gains it (all of a combined class's parts, or one track of a dual-classed
// character), the class's new level, the character's new level, and whether it is a catching-up level.
export function levelGain(sheet: SheetData, track?: 'base' | 'second') {
  const t = tracks(sheet);
  const next = nextTrack(t);
  const which = next === 'choose' ? (track ?? 'base') : next;
  const id = which === 'second' ? t.second! : t.base;
  const classLevel = (which === 'second' ? t.secondLevel : t.baseLevel) + 1;
  const catchup = which === 'second' && !t.parity && classLevel <= t.baseLevel;
  const level = Math.max(t.level, classLevel);
  return { tracks: t, which, id, classLevel, catchup, level, choose: next === 'choose' };
}

// The rules' level-up steps that apply to this character at the level it is gaining.
export function levelSteps(sheet: SheetData, track?: 'base' | 'second'): { steps: LevelStep[]; me: Record<string, unknown>; level: number } {
  const rules = rulesFor(sheet.rules);
  const g = levelGain(sheet, track);
  const gaining = rules.getClass(g.id);
  const kindlevel = kindLevels(rules, g.tracks);
  for (const p of gaining.parts ?? [gaining]) kindlevel[p.kind] = Math.max(kindlevel[p.kind] ?? 0, g.classLevel);
  const scores = Object.fromEntries(rules.abilities.map((a) => [a.id, abilityScore(sheet, a.id)]));
  const me = rules.me(sheet.class.name, scores, g.level, { kindlevel, levelling: (gaining.parts ?? [gaining]).map((p) => p.kind), catchup: g.catchup });
  return { steps: rules.levelup.filter((s) => rules.stepApplies(s, me)), me, level: g.level };
}

// Gaining a level (rules.json "levelup") adds an entry to the chronicle: the hit die rolled, any skill training
// (picked by a "train" step, fixed by a "schedule" step) and a feat or note. XP restarts at 0.
export function levelUp(sheet: SheetData, choice: LevelUpChoice, rng: Rng = Math.random): LevelupEntry {
  const rules = rulesFor(sheet.rules);
  const g = levelGain(sheet, choice.track);
  // The class gaining the level: every part of a combined class, or one track of a dual-classed character.
  const cls = rules.getClass(g.id);
  const { steps, me, level: next } = levelSteps(sheet, choice.track);
  const has = (d: LevelStep['do']) => steps.some((s) => s.do === d);
  // Hit points: a die from an "hp" step, plus any fixed amounts ("fixed").
  const fixed = steps.filter((s) => s.do === 'hp' && s.fixed !== undefined).reduce((n, s) => n + (s.fixed ?? 0), 0);
  const rolled = steps.some((s) => s.do === 'hp' && s.fixed === undefined);
  // An entry's "level" is its place in the chronicle; the character's level is worked out from the classes.
  const entry: LevelupEntry = { level: sheet.class.levelups.length + 1, hp: choice.hpRoll ?? (rolled ? rollHitDie(rules, me, rng) : 0) + fixed };
  if (g.tracks.second) {
    entry.class = g.id;
    if (g.catchup) entry.catchup = true;
  }
  // A combined class can do both: one part picks, another trains on schedule.
  if (has('train') && choice.training && rules.trainableAt(cls, g.classLevel).includes(choice.training)) {
    entry[choice.training] = 1;
  }
  // Each class part that trains a skill at its new class level counts, even the same skill twice.
  if (has('schedule')) for (const t of scheduledTraining(cls, g.classLevel)) entry[t] = (entry[t] ?? 0) + 1;
  const feat = choice.feat?.trim();
  if (feat) entry.feat = feat;
  sheet.class.levelups.push(entry);
  sheet.class.xp = 0;
  return entry;
}

// Taking a second class (rules "dualclass"): it costs all current XP, and its first level comes at once, a
// catching-up level with its class's benefits (a fighter's +2 hit points, an expert's skill).
export function startSecondClass(sheet: SheetData, second: ClassId): void {
  sheet.class.second = second;
  sheet.class.name = `${sheet.class.name}+${second}`;
  sheet.class.xp = 0;
  ensureHoldings(rulesFor(sheet.rules ?? DEFAULT_RULES).getClass(sheet.class.name), sheet.resources);
}
export function takeSecondClass(sheet: SheetData, second: ClassId, choice: Omit<LevelUpChoice, 'track'> = {}, rng: Rng = Math.random): LevelupEntry {
  startSecondClass(sheet, second);
  return levelUp(sheet, { ...choice, track: 'second' }, rng);
}

// ---- Reading sheets from files -------------------------------------------------

export class SheetError extends Error {}

function fail(name: string, problem: string): never {
  throw new SheetError(`${name || 'A character'}: ${problem}`);
}

// Reads 1 / -1, or hand-typed "+", "+1", "-", "-1"; also 2 or 3 for training
// a combined class got from more than one of its classes at once.
export function parseTally(v: unknown): Tally | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (s === '+') return 1;
  if (s === '-') return -1;
  const m = /^([+-]?)([123])$/.exec(s);
  return m ? (m[1] === '-' ? -Number(m[2]) : Number(m[2])) : null;
}

// Reads 3, "3" or "+3".
function parseHp(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\+?\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// Only images: a picture cached on the device, a web link, or (older sheets) an
// inline picture, which the app moves into its cache. Nothing that could run.
function portrait(v: unknown): string {
  if (typeof v !== 'string') return '';
  const p = v.trim();
  return /^cache:[\w-]+$/.test(p) || /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p) || /^https:\/\/\S+$/.test(p) ? p : '';
}

const withoutKey = (o: any, key: string) => {
  if (!o || typeof o !== 'object') return o;
  const { [key]: _, ...rest } = o;
  return rest;
};
const count = (v: unknown, fallback = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : fallback);
const text = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);

function readArmor(rules: Ruleset, a: any): ArmorItem {
  const id = text(a?.id) || itemId();
  const bonus = count(a?.bonus);
  const enchantment = readEnchantment(rules, a?.enchantment);
  const entry = resolveItem(text(a?.ref));
  if (entry?.kind === 'armor') return { id, ref: a.ref, name: text(a?.name) || entry.name, ...armorStats(entry), bonus, ...(enchantment ? { enchantment } : {}) };
  // No reference, or one this device can't find: the sheet's own numbers.
  const types = rules.gear.armor.map((k) => k.type);
  const type = types.includes(a?.type) ? a.type : types[0];
  const { ref, ...base } = newArmor(rules, type, text(a?.name) || undefined);
  const encumbrance = count(a?.encumbrance, base.encumbrance);
  const keep = text(a?.ref) || (encumbrance === base.encumbrance ? ref : '');
  return { ...base, id, ...(keep ? { ref: keep } : {}), encumbrance, bonus, ...(enchantment ? { enchantment } : {}) };
}

function readWeapon(rules: Ruleset, w: any): WeaponItem {
  const id = text(w?.id) || itemId();
  const bonus = count(w?.bonus);
  const enchantment = readEnchantment(rules, w?.enchantment);
  const entry = resolveItem(text(w?.ref));
  if (entry?.kind === 'weapon') return { id, ref: w.ref, name: text(w?.name) || entry.name, ...weaponStats(entry), bonus, ...(enchantment ? { enchantment } : {}) };
  const base = newWeapon(rules, text(w?.type) || text(w?.name, 'Weapon'), text(w?.name) || undefined);
  const item: WeaponItem = {
    id,
    ...(text(w?.ref) ? { ref: text(w.ref) } : base.ref ? { ref: base.ref } : {}),
    name: base.name,
    type: base.type,
    size: (rules.hands.sizes ?? []).includes(w?.size) ? w.size : base.size,
    encumbrance: count(w?.encumbrance, base.encumbrance),
    reach: count(w?.reach, base.reach),
    range: count(w?.range, base.range),
    ranged: typeof w?.ranged === 'boolean' ? w.ranged : base.ranged,
    shield: typeof w?.shield === 'boolean' ? w.shield : base.shield,
    bonus,
    ...(enchantment ? { enchantment } : {}),
    properties: Array.isArray(w?.properties) ? w.properties.map(String) : base.properties
  };
  return item;
}

// Book entries and preparations: a ref into the equipment file, or a name that is matched
// against it (older sheets), or free text. A ref's circle or rarity comes from the file
// unless the entry can be made at several.
function readMagic(rules: Ruleset, system: MagicSystem | undefined, x: any): BookEntry {
  const given = text(x?.ref) || (/^[\w-]+:[\w-]+$/.test(text(x?.magic)) ? text(x.magic) : '');
  const named = given ? '' : text(x?.magic).trim();
  let ref = given;
  let found: MagicEntry | undefined = given ? resolveMagic(given) : undefined;
  const match = !given && named ? rules.equipment.findMagic(named, system) : undefined;
  if (match) [found, ref] = [match, match.ref];
  const stored = circle(x?.circle);
  if (!found) return { ...(ref ? { ref } : {}), magic: named || text(x?.name) || (ref ? ref : ''), circle: stored };
  const sys = rules.magicSystem(found.system);
  const levels = magicLevels(found, sys);
  return { ref, magic: named || text(x?.name) || found.name, circle: magicLevel(found, sys) ?? (levels.includes(stored) ? stored : levels[0] ?? stored) };
}

// What the sheet holds of each list and pool, by id. A list entry or preparation is read like any magic (matched
// against the list's catalog system); a counter keeps its uses. Keys the class doesn't have are kept too.
function readHoldings(rules: Ruleset, cls: CharacterClass, raw: unknown): Holdings {
  const res = resourcesOf(cls)?.res;
  const systemOf = (id: string) => {
    const pool = res?.pools?.find((p) => p.id === id);
    return res?.lists?.find((l) => l.id === (pool?.from ?? id))?.holds?.system;
  };
  const out: Holdings = {};
  for (const [id, h] of Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})) {
    let v: Holding | undefined;
    // A list known whole keeps nothing on the sheet (entries learned before the rules said so are dropped).
    if (res?.lists?.some((l) => l.id === id && l.all)) continue;
    if (Array.isArray(h)) {
      const slots = res?.pools?.some((p) => p.id === id && p.kind === 'slots') || h.some((x: any) => typeof x?.spent === 'boolean');
      const byTag = res?.pools?.some((p) => p.id === id && p.prepares === 'tag');
      v = h.map((x: any) =>
        byTag ? { tag: text(x?.tag), magic: text(x?.tag), circle: circle(x?.circle), spent: x?.spent === true }
        : slots ? { ...readMagic(rules, systemOf(id), x), spent: x?.spent === true, ...(text(x?.choice) ? { choice: text(x.choice) } : {}) } : readMagic(rules, systemOf(id), x)
      );
    } else if (h && typeof h === 'object') v = { used: count((h as { used?: unknown }).used, 0) };
    if (v) out[id] = v;
  }
  return ensureHoldings(cls, out);
}

// Plain picked or written values by id; anything else is dropped.
function readAttributes(v: unknown): Record<string, string | number | boolean> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out = Object.fromEntries(Object.entries(v).filter(([, x]) => ['string', 'number', 'boolean'].includes(typeof x)));
  return Object.keys(out).length ? out : undefined;
}

// The catalog system a list holds, found on any class of the rules that has it.
function listSystem(rules: Ruleset, listId: string | undefined): MagicSystem | undefined {
  if (!listId) return undefined;
  for (const c of rules.classes) for (const l of resourcesOf(c)?.res.lists ?? []) if (l.id === listId) return l.holds?.system;
  return undefined;
}

// A list kept in items (rules "in": "item") has its entries written in a carried book. Entries held for it under
// resources (older sheets, and the converter below) go into the first such book, which is added if there is none.
function intoBooks(rules: Ruleset, cls: CharacterClass, sheet: SheetData): SheetData {
  for (const list of resourcesOf(cls)?.res.lists ?? []) {
    if (list.in !== 'item') continue;
    const loose = sheet.resources[list.id];
    delete sheet.resources[list.id];
    if (!Array.isArray(loose) || !loose.length) continue;
    let book = holdersOf(list, sheet.inventory.items)[0];
    if (!book) {
      const ref = rules.equipment.items.find((x) => x.holds === list.id);
      if (!ref) continue;
      book = newItem(rules, ref.name);
      sheet.inventory.items.push(book);
    }
    book.entries = [...(book.entries ?? []), ...loose.map(({ ref, magic, circle }) => ({ ...(ref ? { ref } : {}), magic, circle }))];
  }
  return sheet;
}

function compactMagic<T extends BookEntry>(rules: Ruleset, b: T): object {
  const entry = resolveMagic(b.ref);
  if (!entry) return b;
  const { circle: level, ...rest } = b;
  return magicLevel(entry, rules.magicSystem(entry.system)) === undefined ? { ...rest, circle: level } : rest;
}

// Carried gear: a plain name (older sheets) or { id, ref, name, qty, enchantment }.
function readItem(rules: Ruleset, x: any): CarriedItem[] {
  if (typeof x === 'string') return x.trim() ? [newItem(rules, x)] : [];
  if (typeof x !== 'object' || x === null) return [];
  const ref = text(x.ref);
  const enchantment = readEnchantment(rules, x.enchantment);
  const name = text(x.name).trim() || resolveItem(ref)?.name || enchantment?.name;
  if (!name) return [];
  const qty = Math.max(1, count(x.qty, 1));
  const item: CarriedItem = ref ? { id: text(x.id) || itemId(), ref, name, qty } : { ...newItem(rules, name, qty), id: text(x.id) || itemId() };
  // A book's entries are read like any list's (matched against the catalog).
  const holds = resolveItem(ref)?.holds;
  // A book saved without entries gets those it comes written with.
  const entries = Array.isArray(x.entries) ? x.entries.map((b: any) => readMagic(rules, listSystem(rules, holds), b)) : holds ? bookEntries(rules, ref) : undefined;
  return [{ ...item, ...(enchantment ? { enchantment } : {}), ...(entries ? { entries } : {}) }];
}

// A dweomer: { ref, rarity, charges, quality, cursed }, a bare ref ("mm:earthbreaker"),
// or free text (older sheets), which is matched against the equipment file's dweomers.
function readEnchantment(rules: Ruleset, v: unknown): Enchantment | undefined {
  const o: Record<string, any> = typeof v === 'string' ? (/^[\w-]+:[\w-]+$/.test(v.trim()) ? { ref: v.trim() } : { name: v }) : typeof v === 'object' && v ? v : {};
  let ref = text(o.ref);
  let entry: MagicEntry | undefined = ref ? resolveMagic(ref) : undefined;
  const written = text(o.name).trim();
  if (!ref && written) {
    const match = rules.equipment.findMagic(written, rules.enchantSystems);
    if (match) [entry, ref] = [match, match.ref];
  }
  // A built-in dweomer this ruleset replaces with its own (a later file's entry of the same name) moves to it.
  if (entry && isBuiltIn(ref.split(':')[0])) {
    const own = rules.equipment.findMagic(entry.name, entry.system);
    if (own && own.ref !== ref && isBuiltIn(own.ref.split(':')[0])) [entry, ref] = [own, own.ref];
  }
  const name = written || entry?.name || ref;
  if (!name) return undefined;
  const e: Enchantment = { ...(ref ? { ref } : {}), name };
  const rarities = entry ? entryRarities(entry) : [];
  const rarity = RARITIES.includes(o.rarity) ? (o.rarity as Rarity) : undefined;
  if (entry && !fixedRarity(entry)) e.rarity = rarity && rarities.includes(rarity) ? rarity : rarities[0];
  else if (!entry && rarity) e.rarity = rarity;
  if (Number.isInteger(o.charges) && o.charges >= 0) e.charges = o.charges;
  if (['good', 'fair', 'poor'].includes(o.quality)) e.quality = o.quality;
  if (o.cursed === true) e.cursed = true;
  if (DAMAGE_TYPES.includes(o.element)) e.element = o.element;
  return e;
}

function readInventory(rules: Ruleset, inv: any): SheetData['inventory'] {
  const gear = readGear(rules, inv);
  const items: CarriedItem[] = (Array.isArray(inv.items) ? inv.items : []).flatMap((x: unknown) => readItem(rules, x));
  return { armor: gear.armor, weapons: gear.weapons, items, equipped: { ...gear.equipped, ...readWornItems(rules, inv.equipped, items) } };
}

// What fills the worn-item slots: only the rules' item slots, and only ids of carried items.
function readWornItems(rules: Ruleset, raw: unknown, items: CarriedItem[]): Equipped {
  const out: Equipped = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const s of rules.itemSlots) {
    const id = (raw as Record<string, unknown>)[s.id];
    if (typeof id === 'string' && items.some((i) => i.id === id)) out[s.id] = id;
  }
  return out;
}

// Version 1 had armor as { rating, worn } and weapons as { name, damage, range };
// those become items, worn and wielded as before.
function readGear(rules: Ruleset, inv: any): Pick<SheetData['inventory'], 'armor' | 'weapons'> & { equipped: Equipped } {
  const legacy = inv.armor && !Array.isArray(inv.armor);
  const armor: ArmorItem[] = legacy
    ? Number(inv.armor.rating) > 0 || text(inv.armor.worn)
      ? [{ ...newArmor(rules, rules.gear.armor[Math.min(2, Math.max(1, Number(inv.armor.rating) || 1)) - 1]?.type ?? '', text(inv.armor.worn) || undefined) }]
      : []
    : (Array.isArray(inv.armor) ? inv.armor : []).map((a: any) => readArmor(rules, a));
  const weapons: WeaponItem[] = (Array.isArray(inv.weapons) ? inv.weapons : []).map((w: any) => {
    const item = readWeapon(rules, w);
    // A version-1 ranged weapon that isn't in the equipment list still shoots.
    if (!('type' in (w ?? {})) && w?.range === 'ranged' && !rules.weaponKind(item.type)) item.ranged = true;
    // A weapon whose numbers differ from its equipment file entry is custom.
    if (item.ref && resolveItem(item.ref) && !matchesRef(item)) delete item.ref;
    return item;
  });
  // Everything worn and held, by the rules' slot ids.
  const raw: Record<string, unknown> = typeof inv.equipped === 'object' && inv.equipped ? inv.equipped : {};
  if (legacy || (!rules.slots.some((s) => s.holds !== 'item' && s.id in raw))) {
    return { armor, weapons, equipped: defaultLoadout(rules, armor, weapons) };
  }
  const [h0, h1] = rules.handSlots;
  // A granted weapon (lib/grants.ts) isn't carried: its id stays, and empties the hand once nothing grants it.
  const has = (list: { id: string }[], id: unknown) => (typeof id === 'string' && (list.some((g) => g.id === id) || id.startsWith('grant:')) ? id : '');
  const main = has(weapons, raw[h0?.id ?? '']);
  let off = has(weapons, raw[h1?.id ?? '']);
  // The same id in both hands means a weapon held two-handed by choice; only one that can go either way can be.
  const mainWeapon = weapons.find((w) => w.id === main);
  if (off && off === main && !(mainWeapon && !mainWeapon.shield && eitherGrip(rules, mainWeapon))) off = '';
  const equipped: Equipped = {};
  setHands(rules, equipped, [main, off]);
  setArmorWorn(rules, equipped, has(armor, raw[rules.armorSlot?.id ?? '']));
  return { armor, weapons, equipped };
}

function circle(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 9 ? n : 1;
}

// What a follower or beast starts with where its saved entry gives nothing (rules "retinue".start).
function blankFollowerFields(rules: Ruleset, kindId?: string): Follower {
  const k = rules.retinueKind(kindId);
  const start = k?.start ?? {};
  const hp = start.hp ?? 1;
  return {
    id: newId(),
    name: k?.one ?? 'Follower',
    // A saved kind the rules don't have (yet) is kept as written.
    kind: kindId ?? k?.id ?? '',
    level: 1,
    abilities: zeroAbilities(),
    hitDice: 1,
    hpMax: hp,
    hp,
    attitude: start.attitude ?? '',
    traits: [],
    wage: start.wage ?? '',
    notes: ''
  };
}

export { blankFollowerFields as blankFollower };

// Checks a sheet from a file (or storage) and returns a clean copy.
// Hand-written files may use "+"/"-" tallies and "+3" hit points.
export function readSheet(raw: unknown, existing?: (id: string) => SheetData | undefined): SheetData {
  if (typeof raw !== 'object' || raw === null) throw new SheetError('This file has a character the app does not recognize');
  // Files in parts (stats, gear, knowledge, flavor) are joined first; a file holding only some
  // parts takes the rest from the character with the same id already on the device.
  const f = (isInParts(raw) ? joinParts(raw, existing) : raw) as Record<string, any>;
  const name = typeof f.name === 'string' ? f.name : '';
  if (f.format !== FORMAT) fail(name, 'not a Hexmarch character sheet');
  const rules = findRules(f.rules);
  if (!rules) fail(name, f.campaign ? `made for the campaign "${f.campaign}"; that campaign isn't on this device` : `unknown rules "${f.rules}"`);
  if (!rules.hasOrigin(f.origin)) fail(name, `${rules.name} has no origin "${f.origin}"`);
  if (!rules.hasClass(f.class?.name)) fail(name, `${rules.name} has no class "${f.class?.name}"`);
  const cls = rules.getClass(f.class.name);

  const scores: Abilities = {};
  const abilities = {} as SheetData['abilities'];
  const spec = skillSpec(rules);
  const [lo, hi] = rules.attributeGroup(rules.creation.find((x) => x.do === 'roll')?.group ?? '')?.range ?? [-Infinity, Infinity];
  const talentIds = spec.ids;
  for (const a of rules.abilities) {
    const v = f.abilities?.[a.id];
    const n = typeof v === 'object' && v !== null ? v.score : v;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < lo || n > hi) fail(name, `${a.name} must be a whole number from ${lo} to ${hi}`);
    scores[a.id] = n;
    if (!spec.owners.has(a.id)) {
      abilities[a.id] = n;
      continue;
    }
    const entry: AbilityEntry = { score: n };
    for (const [key, t] of Object.entries(typeof v === 'object' && v !== null ? v : {})) {
      if (key === 'score') continue;
      const step = parseTally(t);
      if (!talentIds.has(key) || step === null) fail(name, `can't read "${key}": ${JSON.stringify(t)} under ${a.name}; use a talent name with 1 or -1`);
      entry[key as TalentId] = step;
    }
    abilities[a.id] = entry;
  }

  const given: unknown[] = Array.isArray(f.class.levelups) ? f.class.levelups : [];
  if (!given.length) fail(name, 'class.levelups needs at least the level 1 entry');
  // A dual-classed character has an entry for each class level, so up to twice the level cap.
  const maxEntries = (rules.mechanics.maxLevel ?? 10) * 2;
  if (given.length > maxEntries) fail(name, `more than ${maxEntries} level-ups`);
  const second = typeof f.class.second === 'string' && cls.id.split('+').includes(f.class.second) ? (f.class.second as ClassId) : undefined;
  const levelups: LevelupEntry[] = given.map((rawEntry, i) => {
    const r = (rawEntry ?? {}) as Record<string, unknown>;
    const level = i + 1;
    if (r.level !== undefined && r.level !== level) fail(name, `levelups are out of order at level ${level}`);
    const hp = r.hp === undefined && level === 1 ? rules.startingHp(rules.me(cls.id, scores, 1)) : parseHp(r.hp);
    if (hp === null) fail(name, `level ${level} needs "hp" as a whole number, like 3`);
    const entry: LevelupEntry = { level, hp };
    for (const [key, t] of Object.entries(r)) {
      if (key === 'level' || key === 'hp') continue;
      if (key === 'feat') {
        if (typeof t === 'string' && t.trim()) entry.feat = t.trim();
        continue;
      }
      // Dual-classing: which class gained it, and a catching-up level.
      if (key === 'class') {
        if (second && typeof t === 'string' && t) entry.class = t;
        continue;
      }
      if (key === 'catchup') {
        if (second && t === true) entry.catchup = true;
        continue;
      }
      const step = parseTally(t);
      if (!talentIds.has(key) || step === null) fail(name, `can't read "${key}": ${JSON.stringify(t)} at level ${level}`);
      entry[key as TalentId] = step;
    }
    return entry;
  });

  const inv = f.inventory ?? {};
  const sheet: SheetData = {
    format: FORMAT,
    version: FORMAT_VERSION,
    rules: normalizeRulesId(f.rules),
    ...(typeof f.campaign === 'string' && f.campaign ? { campaign: f.campaign } : {}),
    ...(f.owner === 'referee' ? { owner: 'referee' as const } : {}),
    ...(f.dead === true ? { dead: true as const } : {}),
    id: typeof f.id === 'string' && f.id ? f.id : newId(),
    name: name.trim() || 'Unnamed',
    portrait: portrait(f.portrait),
    origin: f.origin,
    ...(typeof f.subtype === 'string' && f.subtype.trim() ? { subtype: f.subtype.trim() } : {}),
    ...(typeof f.form === 'string' && f.form.trim() ? { form: f.form.trim() } : {}),
    class: { name: cls.id, xp: Number.isInteger(f.class.xp) && f.class.xp >= 0 ? f.class.xp : 0, levelups, ...(second ? { second } : {}) },
    abilities,
    inventory: readInventory(rules, inv),
    resources: readHoldings(rules, cls, f.resources),
    ...(readAttributes(f.attributes) ? { attributes: readAttributes(f.attributes) } : {}),
    followers: (Array.isArray(f.followers) ? f.followers : []).map((x: any) => {
      const base = blankFollowerFields(rules, typeof x?.kind === 'string' ? x.kind : undefined);
      return { ...base, ...x, kind: base.kind, id: typeof x?.id === 'string' ? x.id : base.id, abilities: { ...base.abilities, ...x?.abilities } };
    }),
    knowledge: readKnowledge(f.knowledge),
    notes: String(f.notes ?? '')
  };
  return intoBooks(rules, cls, sheet);
}

// Accepts one sheet, a bundle from "Export all", or a plain array of sheets. `existing` finds the
// characters already on the device, which a file holding only some parts updates.
export function importFile(data: unknown, existing?: (id: string) => SheetData | undefined): SheetData[] {
  const list = Array.isArray(data) ? data : (data as { characters?: unknown })?.characters ?? [data];
  if (!Array.isArray(list) || !list.length) throw new SheetError('No characters found in this file');
  return list.map((r) => readSheet(r, existing));
}

// The sheet as saved and exported: referenced items keep only their ref and what's
// unique to them.
export function writeSheet(d: SheetData): object {
  const inv = d.inventory;
  const rules = rulesFor(d.rules ?? DEFAULT_RULES);
  return {
    ...d,
    version: FORMAT_VERSION,
    inventory: {
      ...inv,
      armor: inv.armor.map(compactArmor),
      weapons: inv.weapons.map(compactWeapon),
      items: inv.items.map((i) => ({ ...compactItem(i), ...(i.entries ? { entries: i.entries.map((b) => compactMagic(rules, b)) } : {}) }))
    },
    resources: Object.fromEntries(Object.entries(d.resources).map(([id, h]) => [id, Array.isArray(h) ? h.map((b) => ('tag' in b && b.tag ? { tag: b.tag, circle: b.circle, spent: (b as Preparation).spent } : compactMagic(rules, b))) : h]))
  };
}

// ---- Parts -------------------------------------------------------------------------------
// An exported character is four parts, each of which can be saved or loaded on its own:
//   stats      origin, class (XP and level-ups), abilities, followers
//   gear       inventory: armor, weapons, items, what's worn and wielded, spellbook and preparations
//   knowledge  what the character knows (dated entries)
//   flavor     name, portrait, notes
// Every file carries the header (format, version, id, rules, campaign, owner) so a part finds its
// character. A file with all four is a whole character; CHARACTER_FORMAT.md has the layout.
export const PARTS = ['stats', 'gear', 'knowledge', 'flavor'] as const;
export type Part = (typeof PARTS)[number];

// A flat sheet (version 3, and the device's own storage) has "knowledge" too, beside "class".
export function isInParts(raw: unknown): boolean {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return false;
  return 'stats' in o || 'gear' in o || 'flavor' in o || ('knowledge' in o && !('class' in o));
}

// The parts a file holds; none for a flat sheet.
export function partsIn(raw: unknown): Part[] {
  const o = raw as Record<string, unknown> | null;
  return isInParts(o) ? PARTS.filter((p) => p in (o as object)) : [];
}

// Turns a file in parts back into the flat layout readSheet checks.
function joinParts(raw: object, existing?: (id: string) => SheetData | undefined): Record<string, unknown> {
  const f = raw as Record<string, any>;
  const have = partsIn(f);
  const old = typeof f.id === 'string' && existing ? existing(f.id) : undefined;
  const missing = PARTS.filter((p) => !have.includes(p));
  if (missing.includes('stats') && !old) {
    const who = typeof f.flavor?.name === 'string' && f.flavor.name ? `"${f.flavor.name}"` : 'This character';
    throw new SheetError(`${who}: this file holds only their ${have.join(' and ')}. Load it on a device that has the character, or load their stats first.`);
  }
  const base = old ? (writeSheet(old) as Record<string, any>) : {};
  const stats = f.stats ?? {}, flavor = f.flavor ?? {};
  return {
    format: f.format,
    version: f.version,
    rules: f.rules ?? base.rules,
    ...(f.campaign ?? base.campaign ? { campaign: f.campaign ?? base.campaign } : {}),
    ...(f.owner ?? base.owner ? { owner: f.owner ?? base.owner } : {}),
    // Every part's header says whether the character is dead.
    ...(f.dead === true ? { dead: true } : {}),
    id: f.id ?? base.id,
    name: have.includes('flavor') ? flavor.name : base.name,
    portrait: have.includes('flavor') ? flavor.portrait : base.portrait,
    notes: have.includes('flavor') ? flavor.notes : base.notes,
    origin: have.includes('stats') ? stats.origin : base.origin,
    ...((have.includes('stats') ? stats.subtype : base.subtype) ? { subtype: have.includes('stats') ? stats.subtype : base.subtype } : {}),
    ...((have.includes('stats') ? stats.form : base.form) ? { form: have.includes('stats') ? stats.form : base.form } : {}),
    class: have.includes('stats') ? stats.class : base.class,
    abilities: have.includes('stats') ? stats.abilities : base.abilities,
    attributes: have.includes('stats') ? stats.attributes : base.attributes,
    followers: have.includes('stats') ? stats.followers : base.followers,
    // The gear part carries resources beside the inventory (preparations are things you carry).
    inventory: have.includes('gear') ? withoutKey(f.gear, 'resources') : base.inventory,
    resources: have.includes('gear') ? f.gear?.resources : base.resources,
    knowledge: have.includes('knowledge') ? f.knowledge : base.knowledge
  };
}

// The character as exported: the header and the parts asked for (all four by default).
export function writeParts(d: SheetData, parts: readonly Part[] = PARTS): Record<string, unknown> {
  const w = writeSheet(d) as Record<string, any>;
  const out: Record<string, unknown> = {
    format: FORMAT,
    version: FORMAT_VERSION,
    id: w.id,
    rules: w.rules,
    ...(w.campaign ? { campaign: w.campaign } : {}),
    ...(w.owner ? { owner: w.owner } : {}),
    ...(w.dead ? { dead: true } : {})
  };
  if (parts.includes('flavor')) out.flavor = { name: w.name, portrait: w.portrait, notes: w.notes };
  if (parts.includes('stats')) out.stats = { origin: w.origin, ...(w.subtype ? { subtype: w.subtype } : {}), ...(w.form ? { form: w.form } : {}), class: w.class, abilities: w.abilities, ...(w.attributes ? { attributes: w.attributes } : {}), followers: w.followers };
  if (parts.includes('gear')) out.gear = { ...w.inventory, resources: w.resources };
  if (parts.includes('knowledge')) out.knowledge = w.knowledge;
  return out;
}

export function exportBundle(list: SheetData[]) {
  return { format: 'hexmarch-characters', version: FORMAT_VERSION, characters: list.map((d) => writeParts(d)) };
}
