// The rules engine shared by Materia Mundi and E9: abilities, talents, throws,
// attitudes. Each ruleset's origins, classes, origin roll tables and the few
// mechanics that differ live in JSON in the rules modules: modules/e9-core/rules.json, and
// modules/mm-core/rules.json, which "extends" E9 with its own origins and classes (see extendRules).
// A sheet records which ruleset built it.
// Page numbers in comments refer to the Materia Mundi Compendium unless noted.

import mmOptions from '../../../modules/mm-core/rules.json';
import e9Options from '../../../modules/e9-core/rules.json';
import { CORE_RULES } from './core-modules';
import { hasProcedure, proceduresFor, runProcedure, type ProcedureLib } from './procedures';
import { catalogFor, type Catalog, type MagicSystem } from '../equipment/equipment';

export type AbilityId = 'con' | 'str' | 'dex' | 'int' | 'wis' | 'cha';

export type TalentId =
  | 'agility' | 'finesse' | 'stealth'
  | 'lore' | 'medicine' | 'craft'
  | 'alertness' | 'intuition' | 'survival'
  | 'bearing' | 'charm' | 'wit';

// Ids come from the ruleset's JSON, e.g. "human" or "warrior".
export type OriginId = string;
export type ClassId = string;

export type ClassKind = 'fighter' | 'expert' | 'magic-user';

export interface Ability {
  id: AbilityId;
  name: string;
  short: string;
  save: string;
  saveHint: string;
}

// Rolled in this order (p. 8).
export const ABILITIES: Ability[] = [
  { id: 'con', name: 'Constitution', short: 'Con', save: 'Death', saveHint: 'disease or poison' },
  { id: 'str', name: 'Strength', short: 'Str', save: 'Hold', saveHint: 'knockdown or paralysis' },
  { id: 'dex', name: 'Dexterity', short: 'Dex', save: 'Blast', saveHint: 'a cone, ray, or explosion' },
  { id: 'int', name: 'Intelligence', short: 'Int', save: 'Trick', saveHint: 'illusion or beguilement' },
  { id: 'wis', name: 'Wisdom', short: 'Wis', save: 'Curse', saveHint: 'a magic spell' },
  { id: 'cha', name: 'Charisma', short: 'Cha', save: 'Fear', saveHint: 'morale checks' }
];

export interface Talent {
  id: TalentId;
  name: string;
  ability: AbilityId;
  use: string;
}

// p. 10 and p. 14.
export const TALENTS: Talent[] = [
  { id: 'agility', name: 'Agility', ability: 'dex', use: 'Climb, balance, precise athletics' },
  { id: 'finesse', name: 'Finesse', ability: 'dex', use: 'Pick locks, disarm traps, craft or repair' },
  { id: 'stealth', name: 'Stealth', ability: 'dex', use: 'Move silently, hide, ambush, pick pockets' },
  { id: 'lore', name: 'Lore', ability: 'int', use: 'Languages, codes, history, religion, culture' },
  { id: 'medicine', name: 'Medicine', ability: 'int', use: 'Elixirs and toxins, treat injury or disease' },
  { id: 'craft', name: 'Craft', ability: 'int', use: 'Brew potions, enchant or identify scrolls and magic items, sense the supernatural, math and engineering' },
  { id: 'alertness', name: 'Alertness', ability: 'wis', use: 'Spot traps and secret doors, avoid surprise' },
  { id: 'intuition', name: 'Intuition', ability: 'wis', use: 'Read intentions, sense danger' },
  { id: 'survival', name: 'Survival', ability: 'wis', use: 'Navigate, forage, track, make camp' },
  { id: 'bearing', name: 'Bearing', ability: 'cha', use: 'Composure, manage followers, morale' },
  { id: 'charm', name: 'Charm', ability: 'cha', use: "Sway a creature's attitude toward you" },
  { id: 'wit', name: 'Wit', ability: 'cha', use: 'Persuade, change behavior or beliefs' }
];

// 3d6 total to ability score (p. 9).
export function abilityFromRoll(total: number): number {
  if (total <= 3) return -3;
  if (total <= 5) return -2;
  if (total <= 8) return -1;
  if (total <= 12) return 0;
  if (total <= 15) return 1;
  if (total <= 17) return 2;
  return 3;
}

export const ABILITY_LABELS: Record<number, string> = {
  [-3]: 'Disabled',
  [-2]: 'Impaired',
  [-1]: 'Below Average',
  0: 'Average',
  1: 'Above Average',
  2: 'Exceptional',
  3: 'Prodigy'
};

export interface Origin {
  id: OriginId;
  name: string;
  height: string;
  enhanced: AbilityId[];
  deficient: AbilityId[];
  classes: ClassId[];
  note?: string;
  // Fighter feats this origin must pick from at a level, e.g. { "2": ["Battle-Trance: Mystic initiation"] }.
  feats?: Record<string, string[]>;
  // Kinds of this origin that bring their own enhanced ability (trolls: one per element).
  enhancedBy?: 'subtype';
  subtypes?: OriginSubtype[];
  weight?: string;
  page?: number;
  features?: { name: string; summary: string }[];
}

export interface OriginSubtype {
  id: string;
  name: string;
  page?: number;
  form?: string;
  summary?: string;
  enhanced?: AbilityId[];
}

export interface ClassFeature {
  name: string;
  level: number;
  summary: string;
  // The book's own words, for the printed sheet; summary is the short form the app shows.
  text?: string;
}

// What every class of a kind shares (2E: "Magic-User" features, E9 p. 11, Compendium p. 14),
// printed before the class's own features. The book's words only, so no summary.
export interface KindFeatures {
  name?: string;
  page?: number;
  features: { name: string; level: number; text: string; summary?: string }[];
}

export interface CharacterClass {
  id: ClassId;
  name: string;
  kind: ClassKind;
  page: number;
  // First edition only: the ability that sped up experience. Second edition has no primes.
  prime?: AbilityId;
  hitDieBonus: number;
  martial?: string;
  gear: string;
  // Experts: talents they may train at each level (all of them if left out),
  // and levels at which any talent may be trained.
  trainable?: TalentId[];
  anyTalentAt?: number[];
  // Fixed magic-user training at even levels.
  trainingSchedule?: Partial<Record<number, TalentId>>;
  expertise?: TalentId[];
  improvedCritical?: boolean;
  // Fighter feats to suggest at level-up.
  feats?: string[];
  features: ClassFeature[];
  // Magic-users: what holds their known magic and what each preparation is, and how
  // many preparations of each circle (or rarity) they hold at each level, from level 1.
  magic?: {
    // Which kind of magic, for picking from the equipment files.
    system?: MagicSystem;
    book: string;
    prepared: string;
    circleWord: string;
    slots: number[][];
    // Wizards: light armor costs this many preparations of each circle; these armor
    // types (or "shield") stop prepared magic being cast at all.
    armor?: { light: number[]; blockedBy: string[] };
    // Druids: how many glamours they can know at each level, null for all of them.
    known?: (number | null)[];
  };
  // The book the page number points to, when it isn't the ruleset's own.
  book?: string;
  // Set on a combined class such as "fighter+dweomersmith": the classes it is made of.
  parts?: CharacterClass[];
}

// A combined class counts as every kind its parts are.
export function hasKind(cls: CharacterClass, kind: ClassKind): boolean {
  return (cls.parts ?? [cls]).some((p) => p.kind === kind);
}

export function primesOf(cls: CharacterClass): AbilityId[] {
  return [...new Set((cls.parts ?? [cls]).flatMap((p) => (p.prime ? [p.prime] : [])))];
}

// Talents a magic-user part trains automatically at this level. Two parts training
// the same talent list it twice: both trainings count.
export function scheduledTraining(cls: CharacterClass, level: number): TalentId[] {
  return (cls.parts ?? [cls]).map((p) => p.trainingSchedule?.[level]).filter((t): t is TalentId => !!t);
}

// Several classes taken together, all leveling at once on one XP track. An origin
// lists one as "fighter+dweomersmith" to make it that origin's only class.
function combine(parts: CharacterClass[]): CharacterClass {
  const union = <T>(lists: (T[] | undefined)[]) => [...new Set(lists.flatMap((l) => l ?? []))];
  const experts = parts.filter((p) => p.kind === 'expert');
  const gear = new Map<string, string>();
  for (const p of parts) for (const g of p.gear.split(/,\s*/)) gear.set(g.toLowerCase(), g);
  return {
    id: parts.map((p) => p.id).join('+'),
    name: parts.map((p) => p.name).join(' / '),
    kind: parts[0].kind,
    page: parts[0].page,
    book: parts[0].book,
    prime: parts[0].prime,
    hitDieBonus: Math.max(...parts.map((p) => p.hitDieBonus)),
    // Proficiencies come from the first class listed, usually the fighter.
    martial: parts.find((p) => p.martial)?.martial,
    gear: [...gear.values()].join(', '),
    // Any expert part without a list may train anything.
    trainable: experts.some((p) => !p.trainable) ? undefined : union(experts.map((p) => p.trainable)),
    anyTalentAt: union(experts.map((p) => p.anyTalentAt)),
    expertise: union(parts.map((p) => p.expertise)),
    improvedCritical: parts.some((p) => p.improvedCritical),
    feats: union(parts.map((p) => p.feats)),
    features: parts.flatMap((p) => p.features),
    magic: parts.find((p) => p.magic)?.magic,
    parts
  };
}

export interface RollTableResult {
  min: number;
  max: number;
  // Either lands on an origin or sends you to roll on another table.
  origin?: OriginId;
  table?: string;
  // What kind of that origin ("Owl faun", "Stone-troll"), a pucca's animal form, and a line about it.
  subtype?: string;
  form?: string;
  summary?: string;
  enhanced?: AbilityId[];
  // The player picks the subtype (a troll's element on a 12).
  choose?: boolean;
}

// What an origin procedure's "result" step gives (modules/mm-core/procedures/mm.json).
interface OriginResult {
  origin?: OriginId;
  subtype?: string;
  form?: string;
  summary?: string;
  choose?: string | boolean;
}

// Where an origin roll lands.
export interface OriginRoll {
  origin: OriginId;
  subtype?: string;
  form?: string;
  summary?: string;
  choose?: boolean;
  steps: OriginRollStep[];
}

export interface RollTable {
  name: string;
  die: string;
  page?: number;
  results: RollTableResult[];
}

export interface OriginRollStep {
  table: string;
  die: string;
  roll: number;
}

export interface QuickNpcRow {
  max: number;
  class: ClassId;
  origin: OriginId;
  primes: AbilityId[];
}

export interface Mechanics {
  // "all": every class's attack throws improve with level (Materia Mundi).
  // "fighters": only fighters' do; everyone else uses ability alone (E9 p. 11).
  attackProgression: 'all' | 'fighters';
  // Best possible saving or attack throw threshold.
  throwMin: number;
  // NPC talent thresholds by level band: the last row whose "from" is at or below the level.
  npcTalentThresholds?: { from: number; threshold: number }[];
  // Dash speed in paces a round, and while encumbered (E9 2E p. 26).
  dash?: { paces: number; encumbered: number };
  // Carrying capacity as "<base>+str"; past half of it you're encumbered (E9 2E p. 32).
  encumbrance?: { capacity: string; encumberedAt: 'half' };
}

export type ArmorType = 'light' | 'medium' | 'heavy';
export type WeaponSize = 'light' | 'medium' | 'heavy';

// A kind of armor from the ruleset's equipment chapter.
export interface ArmorKind {
  type: ArmorType;
  defense: number;
  encumbrance: number;
  properties: string[];
}

// A kind of weapon (or a shield) from the ruleset's equipment chapter.
export interface WeaponKind {
  type: string;
  size: WeaponSize;
  ranged?: boolean;
  // Paces: short range for ranged weapons, thrown range, or extra melee reach.
  range?: number;
  thrown?: number;
  reach?: number;
  shield?: boolean;
  properties: string[];
  encumbrance: number;
}

export interface GearCatalog {
  page: number;
  armor: ArmorKind[];
  weapons: WeaponKind[];
}

// How the apps show magic (rules.json "magic"; Heph 2026-12-08: nothing hard-coded, the rules say what to render).
export interface MagicSystemDef {
  // The id equipment magic[].system uses.
  id: string;
  name?: string;
  // What one entry is called ("Spell", "Glamour").
  noun?: string;
  // Its list in the Panoply ("Arcane Spells").
  heading?: string;
  // What its tags are called ("Schools").
  tags?: string;
  // Listed by circle, or by rarity.
  by?: 'circle' | 'rarity';
  // A printed card's type line: {name}, {noun}, {tags}, {form}.
  card?: string;
  // A Panoply list of the cantrips its entries carry, under this heading.
  cantrips?: string;
  // Book pages beside its lists.
  links?: { label: string; wiki: string }[];
  // A rarity system's lists for each rarity: {rarity} is the rarity's name; entries of these forms, or of all but these.
  groups?: { label: string; forms?: string[]; except?: string[] }[];
  // The forms its entries can take (a dweomer's: "ring", "potion").
  forms?: string[];
}
export interface MagicRules {
  circles?: string[];
  systems?: MagicSystemDef[];
  rarities?: { id: string; name: string; letter?: string }[];
}

export interface RulesetOptions {
  id: string;
  name: string;
  source: string;
  mechanics: Mechanics;
  // The equipment files characters use by default (src/equipment/), in priority order.
  equipment: string | string[];
  originRoll: { start: string; tables: Record<string, RollTable> };
  origins: Origin[];
  classes: CharacterClass[];
  // Classes taken out of this ruleset and what replaces them on older sheets.
  renamedClasses?: Record<string, ClassId>;
  // Features shared by every class of a kind, by kind ("magic-user").
  kinds?: Partial<Record<ClassKind, KindFeatures>>;
  // The Rules page's foldouts, in order (COMPENDIUM_SECTIONS); all of them when left out.
  compendium?: CompendiumSection[];
  quickNpc?: { die: string; page?: number; note?: string; results: QuickNpcRow[] };
  // The ruleset this one adds to ("e9"): see extendRules.
  extends?: string;
  magic?: MagicRules;
  bestiary?: BestiaryRules;
}

// How the apps treat bestiary creatures (rules.json "bestiary"): what prints as a page, which kinds can be beast
// companions, and the words that make an attack ranged.
export interface BestiaryRules {
  huge?: { kinds?: string[]; sizes?: string[] };
  companions?: { kinds?: string[] };
  ranged?: string[];
}

// A ruleset that "extends" another holds only what it adds. It gets everything of the base, then
// its own name, origin roll and mechanics on top; an origin or class with a base one's id replaces
// it, and new ones are added after. Its own equipment file comes before the base's.
export function extendRules(base: RulesetOptions, add: Partial<RulesetOptions> & { id: string; name: string }): RulesetOptions {
  const byId = <T extends { id: string }>(a: T[], b: T[] = []) => [
    ...a.map((x) => b.find((y) => y.id === x.id) ?? x),
    ...b.filter((y) => !a.some((x) => x.id === y.id))
  ];
  const ids = (e: string | string[] | undefined) => (e === undefined ? [] : Array.isArray(e) ? e : [e]);
  return {
    ...base,
    ...add,
    mechanics: { ...base.mechanics, ...add.mechanics },
    originRoll: add.originRoll ?? base.originRoll,
    origins: byId(base.origins, add.origins),
    classes: byId(base.classes, add.classes),
    renamedClasses: { ...base.renamedClasses, ...add.renamedClasses },
    kinds: extendKinds(base.kinds, add.kinds),
    magic: extendMagic(base.magic, add.magic),
    bestiary: { ...base.bestiary, ...add.bestiary },
    equipment: [...new Set([...ids(add.equipment ?? add.id), ...ids(base.equipment)])]
  };
}

export const COMPENDIUM_SECTIONS = ['classes', 'origins', 'bestiary', 'panoply', 'procedures', 'lore'] as const;
export type CompendiumSection = (typeof COMPENDIUM_SECTIONS)[number];

// Magic: a system with a base one's id adds its fields to it, new systems follow; circles and rarities replace.
function extendMagic(base: MagicRules = {}, add: MagicRules = {}): MagicRules {
  const a = add.systems ?? [];
  const b = base.systems ?? [];
  return {
    circles: add.circles ?? base.circles,
    rarities: add.rarities ?? base.rarities,
    systems: [...b.map((x) => ({ ...x, ...a.find((y) => y.id === x.id) })), ...a.filter((y) => !b.some((x) => x.id === y.id))]
  };
}

// A kind's shared features: the extending ruleset's replace the base's of the same name, new ones follow.
function extendKinds(base: RulesetOptions['kinds'] = {}, add: RulesetOptions['kinds'] = {}): RulesetOptions['kinds'] {
  const out: RulesetOptions['kinds'] = { ...base };
  for (const [kind, k] of Object.entries(add) as [ClassKind, KindFeatures][]) {
    const b = base[kind];
    if (!b || !k) { out[kind] = k; continue; }
    const named = (f: KindFeatures['features'][number]) => k.features?.find((x) => x.name === f.name) ?? f;
    out[kind] = { ...b, ...k, features: [...b.features.map(named), ...(k.features ?? []).filter((f) => !b.features.some((x) => x.name === f.name))] };
  }
  return out;
}

export class Ruleset {
  constructor(readonly options: RulesetOptions) {}

  get id() { return this.options.id; }
  get name() { return this.options.name; }
  get origins() { return this.options.origins; }
  get classes() { return this.options.classes; }
  get originRoll() { return this.options.originRoll; }
  get mechanics() { return this.options.mechanics; }

  // The features a class has from its kinds (each kind once, a combined class's in part order), then its own.
  classFeatures(cls: CharacterClass): ClassFeature[] {
    const kinds = [...new Set((cls.parts ?? [cls]).map((p) => p.kind))];
    const shared = kinds.flatMap((k) => (this.options.kinds?.[k]?.features ?? []).map((f) => ({ name: f.name, level: f.level, summary: f.summary ?? f.text, text: f.text })));
    return [...shared, ...cls.features];
  }
  // The Rules page's foldouts: the ruleset's list, unknown names left out, or all of them.
  get magic(): Required<MagicRules> {
    const m = this.options.magic ?? {};
    return { circles: m.circles ?? [], systems: m.systems ?? [], rarities: m.rarities ?? [] };
  }

  get bestiary(): BestiaryRules {
    return this.options.bestiary ?? {};
  }

  magicSystem(id: string): MagicSystemDef | undefined {
    return this.magic.systems.find((s) => s.id === id);
  }

  get compendium(): CompendiumSection[] {
    const list = this.options.compendium;
    return Array.isArray(list) ? list.filter((x): x is CompendiumSection => (COMPENDIUM_SECTIONS as readonly string[]).includes(x)) : [...COMPENDIUM_SECTIONS];
  }
  // The ruleset's equipment files, or the active campaign's, plus this device's own.
  get equipment(): Catalog {
    const ids = this.options.equipment;
    return catalogFor(Array.isArray(ids) ? ids : [ids]);
  }

  get gear(): GearCatalog {
    return this.equipment.catalog();
  }

  armorKind(type: ArmorType): ArmorKind {
    return this.gear.armor.find((a) => a.type === type) ?? this.gear.armor[0];
  }

  // Case-insensitive, so "longsword" in a class's gear list finds "Longsword".
  weaponKind(type: string): WeaponKind | undefined {
    const t = type.trim().toLowerCase();
    return this.gear.weapons.find((w) => w.type.toLowerCase() === t);
  }

  private combined = new Map<string, CharacterClass>();

  private current(id: string): string {
    return id.split('+').map((part) => this.options.renamedClasses?.[part] ?? part).join('+');
  }

  hasClass(id: unknown): boolean {
    return typeof id === 'string' && this.current(id).split('+').every((part) => this.classes.some((c) => c.id === part));
  }
  hasOrigin(id: unknown): boolean {
    return this.origins.some((o) => o.id === id);
  }
  getClass(id: ClassId): CharacterClass {
    id = this.current(id);
    if (id.includes('+')) {
      if (!this.combined.has(id)) this.combined.set(id, combine(id.split('+').map((part) => this.getClass(part))));
      return this.combined.get(id)!;
    }
    const c = this.classes.find((x) => x.id === id);
    if (!c) throw new Error(`${this.name} has no class "${id}"`);
    return c;
  }
  getOrigin(id: OriginId): Origin {
    const o = this.origins.find((x) => x.id === id);
    if (!o) throw new Error(`${this.name} has no origin "${id}"`);
    return o;
  }

  // An NPC's talent threshold by level, from the ruleset's NPC table (5+ at levels 0 to 2 by default).
  npcTalentThreshold(level: number): number {
    const table = this.mechanics.npcTalentThresholds ?? [{ from: 0, threshold: 5 }, { from: 3, threshold: 4 }, { from: 6, threshold: 3 }, { from: 9, threshold: 2 }];
    let t = table[0]?.threshold ?? 5;
    for (const row of table) if (level >= row.from) t = row.threshold;
    return t;
  }

  // Saving throw threshold from ability + level (p. 10, E9 p. 11).
  throw(abilityPlusLevel: number): number {
    return Math.min(20, Math.max(this.mechanics.throwMin, 15 - abilityPlusLevel));
  }

  attack(classId: ClassId, ability: number, level: number): number {
    const improves = this.mechanics.attackProgression === 'all' || hasKind(this.getClass(classId), 'fighter');
    return this.throw(ability + (improves ? level : 1));
  }

  // Starting hit points: the maximum roll of the hit die, d6 + Con + class bonus.
  startingHp(classId: ClassId, con: number): number {
    return Math.max(1, 6 + con + this.getClass(classId).hitDieBonus);
  }

  hitDieLabel(classId: ClassId, con: number): string {
    const bonus = this.getClass(classId).hitDieBonus + con;
    return bonus === 0 ? 'd6' : `d6${bonus > 0 ? '+' : ''}${bonus}`;
  }

  trainableAt(cls: CharacterClass, level: number): TalentId[] {
    if (!hasKind(cls, 'expert')) return [];
    if (!cls.trainable || cls.anyTalentAt?.includes(level)) return TALENTS.map((t) => t.id);
    return cls.trainable;
  }

  // The ruleset's procedures (rules modules' procedures/*.json), loaded when first needed.
  private procs?: ProcedureLib;
  get procedures(): ProcedureLib {
    return (this.procs ??= proceduresFor(this.id));
  }

  // Rolls the ruleset's "origin" procedure when it has one, otherwise its origin roll tables.
  rollOrigin(rollDie: (sides: number) => number): OriginRoll {
    if (hasProcedure(this.procedures, 'origin')) return this.rollOriginProcedure(rollDie);
    const steps: OriginRollStep[] = [];
    let name = this.originRoll.start;
    for (let guard = 0; guard < 10; guard++) {
      const table = this.originRoll.tables[name];
      const roll = rollDice(table.die, rollDie);
      steps.push({ table: table.name, die: table.die, roll });
      const hit = table.results.find((r) => roll >= r.min && roll <= r.max);
      if (!hit) throw new Error(`${table.name} table has no result for ${roll}`);
      if (hit.origin) {
        const { subtype, form, summary, choose } = hit;
        return { origin: hit.origin, ...(subtype ? { subtype } : {}), ...(form ? { form } : {}), ...(summary ? { summary } : {}), ...(choose ? { choose } : {}), steps };
      }
      name = hit.table!;
    }
    throw new Error('Origin tables loop');
  }

  private rollOriginProcedure(rollDie: (sides: number) => number): OriginRoll {
    const e = runProcedure(this.procedures, 'origin', rollDie);
    const r = (e.result ?? {}) as OriginResult;
    if (!r.origin || !this.origins.some((o) => o.id === r.origin)) {
      throw new Error(`The origin procedure gave no origin of ${this.name}${e.warnings.length ? ': ' + e.warnings.join('; ') : ''}`);
    }
    const steps = e.rolls.map((x) => ({ table: x.label ?? x.roll, die: x.roll, roll: x.total }));
    const { subtype, form, summary } = r;
    return { origin: r.origin, ...(subtype ? { subtype } : {}), ...(form ? { form } : {}), ...(summary ? { summary } : {}), ...(r.choose ? { choose: true } : {}), steps };
  }

  // An origin with its subtype's enhanced abilities, when the subtype brings them (trolls).
  originFor(id: OriginId, subtype?: string): Origin {
    const o = this.getOrigin(id);
    if (o.enhancedBy !== 'subtype') return o;
    const s = o.subtypes?.find((x) => x.name === subtype || x.id === subtype);
    return { ...o, enhanced: s?.enhanced ?? [] };
  }

  // A one-roll follower: the ruleset's quick NPC table if it has one, otherwise an
  // origin roll and a random class from that origin. Primes are +1.
  rollQuickNpc(rollDie: (sides: number) => number): { classId: ClassId; origin: OriginId; primes: AbilityId[] } {
    const table = this.options.quickNpc;
    if (table) {
      const n = rollDice(table.die, rollDie);
      const row = table.results.find((r) => n <= r.max) ?? table.results[table.results.length - 1];
      return { classId: row.class, origin: row.origin, primes: row.primes };
    }
    const origin = this.rollOrigin(rollDie).origin;
    const classes = this.getOrigin(origin).classes;
    const classId = classes[rollDie(classes.length) - 1];
    return { classId, origin, primes: primesOf(this.getClass(classId)) };
  }
}

// "d6" or "2d6", rolled one die at a time and added up.
export function rollDice(die: string, rollDie: (sides: number) => number): number {
  const m = /^(\d*)d(\d+)$/.exec(die.trim());
  if (!m) throw new Error(`Can't roll "${die}"`);
  let total = 0;
  for (let i = 0; i < (Number(m[1]) || 1); i++) total += rollDie(Number(m[2]));
  return total;
}

// "Owl faun", "Arktoi (Bear)", or the origin's own name.
export function originLabel(rules: Ruleset, origin: OriginId, subtype?: string, form?: string): string {
  const o = rules.getOrigin(origin);
  const name = (subtype && o.subtypes?.find((s) => s.id === subtype)?.name) || subtype || o.name;
  return form ? `${name} (${form})` : name;
}

const E9 = e9Options as RulesetOptions;
const MM = mmOptions as unknown as RulesetOptions;

export const RULESETS: Ruleset[] = [
  new Ruleset(MM.extends === E9.id ? extendRules(E9, MM) : MM),
  new Ruleset(E9)
];

const BUILT_IN_RULES = new Set(RULESETS.map((r) => r.id));

export function isBuiltInRules(id: string): boolean {
  return BUILT_IN_RULES.has(id);
}

// A ruleset from a campaign URL. It needs its own id; a later copy of the same one
// replaces the earlier.
export function registerRuleset(options: RulesetOptions): Ruleset {
  if (!options || typeof options !== 'object' || typeof options.id !== 'string' || !options.id) throw new Error('A ruleset needs an "id"');
  if (BUILT_IN_RULES.has(options.id)) throw new Error(`"${options.id}" is a built-in ruleset; give the campaign's its own id`);
  for (const key of ['name', 'mechanics', 'originRoll', 'origins', 'classes', 'equipment'] as const) {
    if (!(key in options)) throw new Error(`Ruleset "${options.id}" has no "${key}"`);
  }
  const r = new Ruleset(options);
  const i = RULESETS.findIndex((x) => x.id === r.id);
  if (i >= 0) RULESETS[i] = r;
  else RULESETS.push(r);
  return r;
}

export const DEFAULT_RULES = 'mm';

// The rules the pickers offer: a built-in ruleset whose module doesn't mark it "private" (core-modules.ts),
// or one a campaign brought. A private ruleset still reads sheets and campaigns that use it.
export function isPickableRules(id: string): boolean {
  return BUILT_IN_RULES.has(id) ? !CORE_RULES[id]?.private : RULESETS.some((r) => r.id === id);
}

// Where the pickers start: DEFAULT_RULES, or the first ruleset offered while that one is private.
export const START_RULES: string = isPickableRules(DEFAULT_RULES) ? DEFAULT_RULES : (RULESETS.find((r) => isPickableRules(r.id))?.id ?? DEFAULT_RULES);

// The rules chosen in Settings, or START_RULES if that choice is no longer offered.
export function settingsRules(id: unknown): Ruleset {
  const r = findRules(id);
  return r && isPickableRules(r.id) ? r : rulesFor(START_RULES);
}

// Sheets saved before E9 support say "1e", the Compendium's first edition.
export function normalizeRulesId(id: unknown): string {
  return id === '1e' || id === undefined ? DEFAULT_RULES : String(id);
}

export function findRules(id: unknown): Ruleset | undefined {
  const n = normalizeRulesId(id);
  return RULESETS.find((r) => r.id === n);
}

export function rulesFor(id: unknown): Ruleset {
  const r = findRules(id);
  if (!r) throw new Error(`Unknown rules "${id}"`);
  return r;
}

// Maximum followers from Bearing threshold (p. 30, E9 p. 32): 6+ -> 1 ... 2+ -> 5.
export function maxFollowers(bearingThreshold: number): number {
  return Math.max(0, 7 - bearingThreshold);
}

export const ATTITUDES = ['Hostile', 'Unfriendly', 'Indifferent', 'Friendly', 'Helpful'] as const;
export type Attitude = (typeof ATTITUDES)[number];

// 2d6 attitude roll (p. 29).
export function attitudeFromRoll(total: number): Attitude {
  if (total <= 3) return 'Hostile';
  if (total <= 5) return 'Unfriendly';
  if (total <= 8) return 'Indifferent';
  if (total <= 10) return 'Friendly';
  return 'Helpful';
}

// Directing followers (p. 30): easy for Helpful, normal for Friendly, hard for Indifferent.
// Morale uses the same scale; worse attitudes are treated as hard.
export function loyaltyDifficulty(attitude: Attitude): Difficulty {
  if (attitude === 'Helpful') return 'easy';
  if (attitude === 'Friendly') return 'normal';
  return 'hard';
}

export type Difficulty = 'easy' | 'normal' | 'hard';

// Personality traits (p. 258): roll a d6 for the column, then a d6 for the trait.
export const NPC_TRAITS: string[][] = [
  ['Forgiving', 'Kind', 'Honorable', 'Cowardly', 'Cruel', 'Vindictive'],
  ['Naive', 'Optimistic', 'Hopeful', 'Doubtful', 'Pessimistic', 'Cynical'],
  ['Selfless', 'Generous', 'Fair', 'Shrewd', 'Selfish', 'Greedy'],
  ['Humble', 'Encouraging', 'Respectful', 'Condescending', 'Boastful', 'Arrogant'],
  ['Cowardly', 'Wary', 'Prudent', 'Honorable', 'Courageous', 'Foolhardy'],
  ['Bitter', 'Stern', 'Reserved', 'Excitable', 'Gentle', 'Sweet']
];
