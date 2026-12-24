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
import { catalogFor, type Catalog } from '../equipment/equipment';
import { formula, formulaNumber, namedScope } from './formula';
import { validateRules } from './validate';
import { fillName, type NameTokens } from './names';

// Ability and skill ids are the rules' own (rules.json "attributes"); the app knows none of them.
export type AbilityId = string;
export type TalentId = string;

// Ids come from the ruleset's JSON, e.g. "human" or "warrior".
export type OriginId = string;
export type ClassId = string;

// A class's kind (E9 fighter, expert, magic-user): the rules' own word, which formulas test with has(me.kinds, ...).
export type ClassKind = string;

export interface Ability {
  id: AbilityId;
  name: string;
  short: string;
  save: string;
  saveHint: string;
}

// What a character is made of (rules.json "attributes", CHARACTER_MODEL.md section 1): groups the rules name, each
// with its items; a derived group's values come from its formula (or an item's own), worked out with me = the character.
export interface AttributeItem {
  id: string;
  label: string;
  short?: string;
  hint?: string;
  formula?: string;
  // Anything else is the module's own, for its formulas and layouts (a save's "ability", an ability's "save").
  [key: string]: unknown;
}
export interface AttributeGroup {
  group: string;
  label: string;
  type: 'score' | 'target' | 'track' | 'rung' | 'text' | 'choice' | 'flag';
  range?: [number, number];
  derived?: boolean;
  check?: string;
  formula?: string;
  // Which of its items' fields point at another group ({"ability": "abilities"}); the validator checks them.
  fields?: Record<string, string>;
  // Only characters this formula holds for have the group (a priest's domain of faith).
  when?: string;
  items: AttributeItem[];
}
// How a roll on a group works (rules.json "checks", CHARACTER_MODEL.md section 2).
export interface CheckDef {
  label?: string;
  dice: string;
  against?: 'target' | 'value';
  add?: 'value';
  pass?: 'atleast' | 'atmost';
  // The dice this check rolls at a step of the rules' spectrum, by step id (E9 {"easy": "2d20kh1", "hard": "2d20kl1"});
  // a step it doesn't name rolls `dice`.
  spectrum?: Record<string, string>;
  // What holding this check's roll offers, over the ruleset's own "modifiers" (field by field).
  modifiers?: RollModifiers;
  // Attack throws (E9 p. 13): a kept roll of `roll` is a critical hit; a class with improvedCritical also scores
  // one when its target is `improved.target` or better and the roll beats it by `improved.by` or more.
  critical?: { roll?: number; improved?: { target: number; by: number } };
}

// The dice a threshold roll uses: a check's dice, its dice along the spectrum, and critical hits.
export type CheckDice = Pick<CheckDef, 'dice' | 'spectrum' | 'critical'>;

// How a character is made (rules.json "creation", CHARACTER_MODEL.md section 3): the steps in order, each one of the
// builder's kinds ("do"), with the rules' own labels and numbers.
// - origin: pick an origin, or roll the rules' origin procedure.
// - roll: roll each attribute of `group` with `roll.dice` (an origin's enhanced/deficient ones with those dice), read
//   the total through the rules' "scores" table; `enter` lets them be typed in, `swap` lets these origins swap a pair.
// - spread: each item of `group` starts at `spread.base`; its `by` attribute's value v moves min(max, |v|) of them to
//   `up` (v > 0) or `down` (v < 0), and the player picks which.
// - class: pick a class the origin allows. train: pick a skill the class can train at level 1. name: the name.
// `when` is a formula on me (the class so far); false skips the step.
// Gaining a level (rules.json "levelup"), step by step, like creation. me is the character at the new level.
// hp: roll the hit die (mechanics.hitDie + the "hitbonus" formula); train: pick a skill the class may train
// (class "trainable", or any); schedule: the class's fixed trainingSchedule; feat: name a feat (class "feats"
// suggested, origin "feats" forced), not one already taken when "unique"; say: show the label. A level with no
// feat step offers a free note instead.
export interface LevelStep {
  step: string;
  after?: string;
  do: 'hp' | 'train' | 'schedule' | 'feat' | 'say';
  label: string;
  when?: string;
  unique?: boolean;
  // hp: a fixed number of hit points instead of a hit die (a catching-up dual-class fighter's +2).
  fixed?: number;
}

// Taking a second class during play (rules.json "dualclass", the mm-dual-classing option): which origins may
// (all when left out; "anyOrigin" lets a referee's option open it to everyone), and the button's words.
export interface DualClassRules {
  origins?: string[];
  anyOrigin?: boolean;
  label?: string;
  about?: string;
}

// How the apps name things (rules.json "names"), as formats with {tokens} (rules/names.ts, NAME_TOKENS): origin;
// character and follower (also any {me.<id>}); beast; classes = what goes between the parts of a combined class's
// name. A character or follower format may be a list of {when, format}: the first whose "when" formula holds.
export type NameChoice = string | { when?: string; format: string }[];
export interface NameRules {
  origin?: string;
  character?: NameChoice;
  follower?: NameChoice;
  // The class as a sheet prints it, e.g. "{class} ({me.domain})" for 2E priests (me.cls.line); "{class}" without.
  class?: NameChoice;
  beast?: string;
  classes?: string;
}
// Without a module's formats: the names alone, no words.
const PLAIN_NAMES: Required<NameRules> = { origin: '{subtype|origin}[ ({form})]', character: '{origin} {class}', follower: '[{origin} ]{class}', class: '{class}', beast: '{hd}', classes: ' / ' };

export interface CreationStep {
  step: string;
  // A step a module adds goes right after this one (by name), not at the end.
  after?: string;
  do: 'origin' | 'roll' | 'spread' | 'class' | 'train' | 'feat' | 'name' | 'procedure' | 'pick';
  // do "pick": the choice attribute the player picks (its item's "options"), recorded on the sheet.
  attribute?: string;
  // do "procedure": the rules procedure to run (procedures/*.json), and the list id its gained entries go into
  // (a starting spellbook); a list kept in items is written into the first carried book.
  procedure?: string;
  into?: string;
  label: string;
  about?: string;
  group?: string;
  roll?: { dice: string; enhanced?: string; deficient?: string };
  enter?: boolean;
  swap?: { origins: string[]; label: string };
  spread?: { by: string; base: number; up: number; down: number; max: number };
  when?: string;
}

// What holding a roll button offers (rules.json "modifiers", CHARACTER_MODEL.md section 2.1). "slide" offers one
// step of the spectrum, an ordered scale from worst to best with the plain roll in the middle (E9 hard, normal,
// easy); "pick" offers checkboxes ticked together, each adding a number or moving along the spectrum. A step or a
// pick may add a number; a step may also change the dice through the check's own "spectrum".
export interface RollModifiers {
  hold?: 'slide' | 'pick';
  spectrum?: RollStep[];
  picks?: RollPick[];
}
export interface RollStep {
  id: string;
  label: string;
  add?: number;
}
export interface RollPick {
  id: string;
  label: string;
  add?: number;
  // Steps along the spectrum, + toward its best end (E9 easy: 1, hard: -1); opposite picks cancel.
  step?: number;
  about?: string;
}

// The E9 engine (this file, character.ts, sheet.ts) still reads three groups by these ids; the rest of the app
// takes everything from the rules. Moving that engine into rules formulas and procedures is CHARACTER_MODEL.md's
// next slices.
export const ENGINE = { abilities: 'abilities', saves: 'saves', skills: 'skills' } as const;

function abilitiesOf(groups: AttributeGroup[]): Ability[] {
  const saves = groups.find((g) => g.group === ENGINE.saves)?.items ?? [];
  return (groups.find((g) => g.group === ENGINE.abilities)?.items ?? []).map((a) => {
    const save = saves.find((x) => x.ability === a.id);
    return { id: a.id as AbilityId, name: a.label, short: a.short ?? a.label, save: save?.label ?? '', saveHint: save?.hint ?? '' };
  });
}
function skillsOf(groups: AttributeGroup[]): Talent[] {
  return (groups.find((g) => g.group === ENGINE.skills)?.items ?? []).map((t) => ({ id: t.id as TalentId, name: t.label, ability: t.ability as AbilityId, use: t.hint ?? '' }));
}

// The root ruleset's (e9-core rules.json) character data. A Ruleset's own getters give its layered copy; these are
// for engine code that has no ruleset at hand. The ids (con, agility, ...) are the E9 engine's keys.
const ROOT = e9Options as unknown as RulesetOptions;
export const ABILITIES: Ability[] = abilitiesOf(ROOT.attributes ?? []);

export interface Talent {
  id: TalentId;
  name: string;
  ability: AbilityId;
  use: string;
}

export const TALENTS: Talent[] = skillsOf(ROOT.attributes ?? []);
// The ends of the root's roll spectrum (worst first, E9 Hard and Easy), for the magic effects that make a roll one
// step better or worse ("easier"/"harder" in equipment effects) until effects name a step themselves.
export const SPECTRUM_ENDS = [ROOT.modifiers?.spectrum?.at(0)?.label ?? '', ROOT.modifiers?.spectrum?.at(-1)?.label ?? ''] as const;

// A 3d6 total to an ability score, by the ruleset's score table (rules.json "scores").
export function abilityFromRoll(total: number, scores: ScoreRow[] = ROOT.scores!): number {
  return (scores.find((r) => total <= r.max) ?? scores[scores.length - 1]).score;
}

export const ABILITY_LABELS: Record<number, string> = Object.fromEntries(ROOT.scores!.map((r) => [r.score, r.label]));

export interface ScoreRow { max: number; score: number; label: string }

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
  // What the class keeps and spends (rules.json class "resources", CHARACTER_MODEL 4): lists such as a
  // spellbook, pools such as prepared spells, and what changes them.
  resources?: ClassResources;
  // The book the page number points to, when it isn't the ruleset's own.
  book?: string;
  // Set on a combined class such as "fighter+dweomersmith": the classes it is made of.
  parts?: CharacterClass[];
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
function combine(parts: CharacterClass[], between: string): CharacterClass {
  const union = <T>(lists: (T[] | undefined)[]) => [...new Set(lists.flatMap((l) => l ?? []))];
  const gear = new Map<string, string>();
  for (const p of parts) for (const g of p.gear.split(/,\s*/)) gear.set(g.toLowerCase(), g);
  return {
    id: parts.map((p) => p.id).join('+'),
    name: parts.map((p) => p.name).join(between),
    kind: parts[0].kind,
    page: parts[0].page,
    book: parts[0].book,
    prime: parts[0].prime,
    hitDieBonus: Math.max(...parts.map((p) => p.hitDieBonus)),
    // Proficiencies come from the first class listed, usually the fighter.
    martial: parts.find((p) => p.martial)?.martial,
    gear: [...gear.values()].join(', '),
    // The parts' lists together; a combination where no part lists any may train anything.
    trainable: parts.some((p) => p.trainable) ? union(parts.map((p) => p.trainable)) : undefined,
    anyTalentAt: union(parts.map((p) => p.anyTalentAt)),
    expertise: union(parts.map((p) => p.expertise)),
    improvedCritical: parts.some((p) => p.improvedCritical),
    feats: union(parts.map((p) => p.feats)),
    features: parts.flatMap((p) => p.features),
    resources: parts.find((p) => p.resources)?.resources,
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
  // The highest level a character can reach.
  maxLevel?: number;
  // NPC talent thresholds by level band: the last row whose "from" is at or below the level.
  npcTalentThresholds?: { from: number; threshold: number }[];
  // Dash speed in paces a round, and while encumbered (E9 2E p. 26).
  dash?: { paces: number; encumbered: number };
  // How high magic can lift an ability past its group's range (E9 +6).
  abilityMax?: number;
  // The hit die every class rolls (E9 d6); a class's hitDieBonus and the rules' "hitbonus" formula add to it.
  hitDie?: string;
}

// Armor types and weapon sizes are the rules' own words (rules.json "hands".sizes, equipment armor types).
export type ArmorType = string;
export type WeaponSize = string;
export type Grip = 'one' | 'two';

// How weapons are held and what they deal (rules.json "hands", E9 2E p. 35). Damage rows are tried in order and
// the first that matches the weapon's size, grip and ranged-ness wins; "add" is a formula (damagebonus) and the
// weapon's own bonus is always added. This is one weapon's own damage; attacks (rules.json "attacks") combine them.
export interface DamageRow {
  sizes?: string[];
  grip?: Grip;
  ranged?: boolean;
  dice: string;
  add?: string;
}
export interface HandsRules {
  // Weapon sizes, smallest first.
  sizes?: string[];
  // How many hands each size can be held in; a shield always takes one.
  grips?: Record<string, Grip[]>;
  damage?: DamageRow[];
  // A bare hand's damage ({unarmed} in an attack's damage).
  unarmed?: { dice: string; add?: string };
  // The words the hand pickers use: shield, melee, ranged, two (a two-handed weapon), granted (from magic), and the
  // full editor's one/two/either hands.
  words?: Record<string, string>;
}
// Where the character holds or wears things (rules.json "slots", Heph 2026-12-11: the module decides). A slot
// "holds" weapons (the hands), and "accepts" what its formula allows, reading the item as item.size, item.ranged,
// item.shield, item.type, item.properties. Slots with the same "group" share an item held in more than one of
// them: a grip of "two" fills the group's first two, and "together" is how the later slot offers holding the first
// slot's item in both. "empty" names a slot with nothing in it; "refuse" says why an item can't go there.
export interface SlotDef {
  id: string;
  label: string;
  // The slot's kind (rules.json "slotKinds"): what holding something there does.
  kind?: string;
  // weapon = a hand (weapons and shields), armor = armor worn, item = a carried item worn (item.form: ring, ...).
  holds?: 'weapon' | 'armor' | 'item';
  group?: string;
  accepts?: string;
  empty?: string;
  refuse?: string;
  together?: string;
  // What this slot shows while the group's first slot's item fills it too ("Main weapon two-handed").
  both?: string;
  // A short word for it in lists ("main"), and for an item filling the whole group ("both hands").
  short?: string;
  twohanded?: string;
  // How a choice in its picker is described, with {tokens} (rules/names.ts): a hand's {shield} {size} {attack} {grip}
  // {bonus} {granted}, armor's {type} {defense}. "none": shown when nothing carried can go in it.
  detail?: string;
  none?: string;
}

// A kind of slot (rules.json "slotKinds", Heph 2026-12-11: the module names its kinds; the app knows only these
// switches). source = where what it holds comes from (items: the carried weapons, armor and items); effects = the
// held thing's magic works while it's there. A carried item that no slot could take works from the pack; one a slot
// could take works only in a slot whose kind has effects.
export interface SlotKind {
  label?: string;
  source: 'items';
  effects?: boolean;
  // More fields formulas read of what fills a slot of this kind: formulas over item.* (E9 wielded "distance": how
  // far the weapon strikes, in paces).
  fields?: Record<string, string>;
}

// The attacks the character can make (rules.json "attacks", Heph 2026-12-11): patterns over the slots. Each pattern
// whose "when" holds is an attack. Formulas read me and each slot by id (main, off: what fills it, or false).
// uses = the slots whose things it attacks with (their names, their magic); from/to = the distance it covers
// (default 1); throw = the named formula giving its attack throw ("melee"); damage = dice with {<slot id>} for that
// slot's weapon's own damage and {unarmed}; notes = a word for a slot while this attack uses it (the off hand's "+d6").
export interface AttackPattern {
  id: string;
  uses?: string[];
  when?: string;
  from?: string;
  to?: string;
  throw?: string;
  damage: string;
  notes?: Record<string, string>;
}
export interface AttacksRules {
  patterns?: AttackPattern[];
  // What a distance is called: the first whose "when" (over band.from, band.to, band.throw) holds; {from} {to}.
  bands?: { when?: string; format: string }[];
}

// How heavy a load gets: each state starts past its formula (encumbered past half your capacity).
export interface LoadState {
  label: string;
  over: string;
}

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
  // Its entries are worked into items (Materia Mundi dweomers: rings, potions, enchanted weapons).
  enchants?: boolean;
  // Items its magic is worked into wear from good to fair to poor without upkeep (Compendium p. 64: arcane).
  wears?: boolean;
  // The only tags that may give a printed card its symbol (arcane: the four schools, never an element).
  iconTags?: string[];
  // Book pages beside its lists.
  links?: { label: string; wiki: string }[];
  // A rarity system's lists for each rarity: {rarity} is the rarity's name; entries of these forms, or of all but these.
  groups?: { label: string; forms?: string[]; except?: string[] }[];
  // The forms its entries can take (a dweomer's: "ring", "potion").
  forms?: string[];
  // A rarity system's preparation circle at each rarity, by form: the first entry whose forms/except matches wins.
  circles?: ({ forms?: string[]; except?: string[] } & Partial<Record<'common' | 'uncommon' | 'rare' | 'legendary', number>>)[];
}
export interface MagicRules {
  systems?: MagicSystemDef[];
  rarities?: { id: string; name: string; letter?: string }[];
}

// A named ordered scale (rules.json "ranks", CHARACTER_MODEL 4.1): order is all the app knows; the sheet stores
// a rank by its place, from 1.
export interface RankDef {
  // The catalog entry field the rank is read from.
  field?: string;
  // What one step of it is called ("Circle").
  label?: string;
  values?: (number | string)[];
  // What the player reads, in full and on a badge or printed line.
  names?: string[];
  short?: string[];
}

// A class's lists, pools and the effects on them (CHARACTER_MODEL 4.2-4.5).
export interface ResourceList {
  id: string;
  label: string;
  // What catalog entries may go in it; free text is always allowed too. "tags": the entry's first tag must be one
  // of these; "except": it must not be (2E druid glamours leave out Song, the bardsongs).
  holds?: { system?: string; tags?: string[]; except?: string[] };
  rank?: string;
  // How many it may hold at each level from 1; null means any number.
  size?: (number | null)[];
  // Known without learning: every catalog entry "holds" matches is in it, and the sheet keeps none (2E priests'
  // miracles, druids' glamours).
  all?: boolean;
  // Kept in things you carry, not in your head: "item" = the list is what is written in the carried items whose
  // equipment entry "holds" this list's id (a wizard's spellbooks). Lose the book, lose the spells.
  in?: 'item';
}
export interface ResourcePool {
  id: string;
  // What one of it is called ("Prepared spell").
  label: string;
  kind: 'slots' | 'counter' | 'free';
  rank?: string;
  // The list it is filled from.
  from?: string;
  // slots: one row per level from 1, slots of each rank value in order.
  table?: number[][];
  // slots: "lower" = a slot holds its rank or any lower one, "same" = only its own.
  holds?: 'lower' | 'same';
  // slots: what a slot is prepared with. "entry" (the default) = one entry of the list; "tag" = a tag and a rank,
  // and using it casts any entry of the list whose first tag matches, at that rank or lower (2E druid talismans).
  prepares?: 'entry' | 'tag';
  // The rules event that brings it back (rules.json "events").
  refresh?: string;
  // counter: how many it holds, by level from 1 (or one number for every level).
  max?: number | number[];
  // counter: what spending an entry of the "from" list costs, by its rank value; 1 when left out.
  cost?: { rank?: string; map: Record<string, number> };
  // slots prepared by tag: the tags it may be prepared with (2E druid materia); all the list's first tags if left out.
  tags?: string[];
  // A formula for the highest rank usable (2E bardsongs: "ceil(me.level / 2)").
  upto?: string;
  // What the rules say about it, shown under its heading (E9: preparations are physical objects you carry).
  about?: string;
  // slots: a formula giving the list (first tags or entry ids) a slot can be cast as, in order, after what it holds;
  // it reads me and slot (slot.tag, slot.rank, slot.name). Without one a tag slot casts its own tag (slotCasts).
  casts?: string;
  // slots: a formula over me and entry (entry.id, entry.name, entry.tags, entry.circle, entry.system) saying whether
  // an entry is offered to prepare; false leaves it off the prepare lists, though it stays known and castable through
  // "casts" (2E priests: Common and domain miracles come from any prayer strip, so preparing them is a waste).
  offer?: string;
  // The rules procedure that runs when an entry is used (procedures/*.json): it gets magic, ref, circle, tag, pool
  // and level, rolls and logs, and may answer {"spend": false} to keep the slot. Without one, using just spends.
  use?: string;
}
export interface ResourceEffect {
  // less: slots taken off each rank of this pool (a counter: off its max, from the first number).
  pool?: string;
  less?: number[];
  // This pool can't be spent while the condition holds.
  block?: string;
  // The condition: a formula over me, slots included (E9: "me.slots.armor and me.slots.armor.type == 'light'").
  // Without one the effect always applies.
  if?: string;
  // What to name as the cause (a formula: "me.slots.armor.name"); the pool's own name when left out.
  by?: string;
}
export interface ClassResources {
  lists?: ResourceList[];
  pools?: ResourcePool[];
  effects?: ResourceEffect[];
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
  ranks?: Record<string, RankDef>;
  // What each refresh event's button says ("rest": "Renew at sunrise/sunset").
  events?: Record<string, string>;
  bestiary?: BestiaryRules;
  hands?: HandsRules;
  slots?: SlotDef[];
  slotKinds?: Record<string, SlotKind>;
  attacks?: AttacksRules;
  load?: LoadState[];
  attributes?: AttributeGroup[];
  checks?: Record<string, CheckDef>;
  // What holding a roll offers, for every check that doesn't say otherwise.
  modifiers?: RollModifiers;
  creation?: CreationStep[];
  levelup?: LevelStep[];
  dualclass?: DualClassRules;
  names?: NameRules;
  // Named formulas the others use (E9 "throw": a save or attack target from x).
  formulas?: Record<string, string>;
  scores?: ScoreRow[];
  attitudes?: AttitudeRules;
  retinue?: RetinueRules;
  npcTraits?: string[][];
  // Damage types and the elements an elemental item can take (layered key by key).
  damage?: { types?: string[]; elements?: string[] };
  // The game's name on a printed sheet, when it isn't the ruleset's name.
  brand?: string;
}

// How the apps treat bestiary creatures (rules.json "bestiary"): what prints as a page, which kinds can be beast
// companions, and the words that make an attack ranged.
export interface BestiaryRules {
  huge?: { kinds?: string[]; sizes?: string[] };
  companions?: { kinds?: string[] };
  // Kinds whose creatures are people, run as NPCs; the first is the kind the app gives the NPCs it makes.
  people?: { kinds?: string[] };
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
    // A class with a base class's id changes it field by field; its resource lists and pools merge by id the
    // same way (mm-core can add one key to the e9-core priest's pool). New classes follow.
    classes: extendClasses(base.classes, add.classes),
    renamedClasses: { ...base.renamedClasses, ...add.renamedClasses },
    kinds: extendKinds(base.kinds, add.kinds),
    magic: extendMagic(base.magic, add.magic),
    // A rank with a base one's id takes the fields it gives (mm-core can add a derive table); "_" keys are notes.
    ranks: Object.fromEntries([...new Set([...Object.keys(base.ranks ?? {}), ...Object.keys(add.ranks ?? {})])].filter((k) => !k.startsWith('_')).map((k) => [k, { ...base.ranks?.[k], ...add.ranks?.[k] }])),
    events: { ...base.events, ...add.events },
    bestiary: { ...base.bestiary, ...add.bestiary },
    // Retinue kinds by id: one with a base kind's id changes it field by field (mm-core can give followers another
    // count), new ones follow (mm-core's beast companions).
    retinue: base.retinue || add.retinue ? { ...base.retinue, ...add.retinue, kinds: [...(base.retinue?.kinds ?? []).map((k) => ({ ...k, ...add.retinue?.kinds?.find((x) => x.id === k.id) })), ...(add.retinue?.kinds ?? []).filter((k) => !base.retinue?.kinds?.some((x) => x.id === k.id))] } : undefined,
    hands: { ...base.hands, ...add.hands },
    // Attack patterns by id: one with a base pattern's id changes it field by field, new ones follow.
    attacks: base.attacks || add.attacks ? { ...base.attacks, ...add.attacks, patterns: [...(base.attacks?.patterns ?? []).map((p) => ({ ...p, ...add.attacks?.patterns?.find((x) => x.id === p.id) })), ...(add.attacks?.patterns ?? []).filter((p) => !base.attacks?.patterns?.some((x) => x.id === p.id))] } : undefined,
    // Slot kinds by name: one with a base kind's name changes it field by field.
    slotKinds: Object.fromEntries([...new Set([...Object.keys(base.slotKinds ?? {}), ...Object.keys(add.slotKinds ?? {})])].filter((k) => !k.startsWith('_')).map((k) => [k, { ...base.slotKinds?.[k], ...add.slotKinds?.[k] } as SlotKind])),
    // Slots by id: one with a base slot's id changes it field by field, new ones follow.
    slots: [...(base.slots ?? []).map((s) => ({ ...s, ...add.slots?.find((x) => x.id === s.id) })), ...(add.slots ?? []).filter((s) => !base.slots?.some((x) => x.id === s.id))],
    // Steps: one with a base step's name changes that step field by field (an option can change just its "when"),
    // new ones follow.
    creation: bySteps(base.creation, add.creation),
    levelup: bySteps(base.levelup, add.levelup),
    dualclass: add.dualclass || base.dualclass ? { ...base.dualclass, ...add.dualclass } : undefined,
    names: { ...base.names, ...add.names },
    load: add.load ?? base.load,
    damage: { ...base.damage, ...add.damage },
    attributes: extendAttributes(base.attributes, add.attributes),
    checks: Object.fromEntries([...new Set([...Object.keys(base.checks ?? {}), ...Object.keys(add.checks ?? {})])].map((k) => [k, { ...base.checks?.[k], ...add.checks?.[k] } as CheckDef])),
    formulas: { ...base.formulas, ...add.formulas },
    modifiers: { ...base.modifiers, ...add.modifiers },
    equipment: [...new Set([...ids(add.equipment ?? add.id), ...ids(base.equipment)])]
  };
}

// A new step with "after" goes right after the step of that name (after any placed there before it); without
// one it follows the rest.
function bySteps<T extends { step: string; after?: string }>(base: T[] = [], add: Partial<T>[] = []): T[] {
  const out = base.map((x) => ({ ...x, ...add.find((y) => y.step === x.step) })) as T[];
  for (const y of add.filter((y) => !base.some((x) => x.step === y.step)) as T[]) {
    let i = y.after ? out.findIndex((x) => x.step === y.after) : -1;
    if (i < 0) { out.push(y); continue; }
    while (i + 1 < out.length && out[i + 1].after === y.after && !base.includes(out[i + 1])) i++;
    out.splice(i + 1, 0, y);
  }
  return out;
}

function extendClasses(base: CharacterClass[] = [], add: CharacterClass[] = []): CharacterClass[] {
  const byIdMerge = <T extends { id: string }>(a: T[] = [], b?: T[]) => (b ? [...a.map((x) => ({ ...x, ...b.find((y) => y.id === x.id) })), ...b.filter((y) => !a.some((x) => x.id === y.id))] : a);
  return [
    ...base.map((c) => {
      const x = add.find((y) => y.id === c.id);
      if (!x) return c;
      const res = c.resources && x.resources ? { ...c.resources, ...x.resources, lists: byIdMerge(c.resources.lists, x.resources.lists), pools: byIdMerge(c.resources.pools, x.resources.pools) } : x.resources ?? c.resources;
      return { ...c, ...x, ...(res ? { resources: res } : {}) };
    }),
    ...add.filter((y) => !base.some((c) => c.id === y.id))
  ];
}

// Attributes: a group with a base one's id takes the fields it gives (an option can change just a formula), and its
// items replace the base's of the same id, new items following; new groups follow.
function extendAttributes(base: AttributeGroup[] = [], add: Partial<AttributeGroup>[] = []): AttributeGroup[] {
  const items = (a: AttributeItem[] = [], b?: AttributeItem[]) => (b ? [...a.map((x) => ({ ...x, ...b.find((y) => y.id === x.id) })), ...b.filter((y) => !a.some((x) => x.id === y.id))] : a);
  return [
    ...base.map((g) => {
      const x = add.find((y) => y.group === g.group);
      return x ? { ...g, ...x, items: items(g.items, x.items) } : g;
    }),
    ...(add.filter((x) => !base.some((g) => g.group === x.group)) as AttributeGroup[])
  ];
}

export const COMPENDIUM_SECTIONS = ['classes', 'origins', 'bestiary', 'panoply', 'procedures', 'lore'] as const;
export type CompendiumSection = (typeof COMPENDIUM_SECTIONS)[number];

// Magic: a system with a base one's id adds its fields to it, new systems follow; rarities replace.
function extendMagic(base: MagicRules = {}, add: MagicRules = {}): MagicRules {
  const a = add.systems ?? [];
  const b = base.systems ?? [];
  return {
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
    return { systems: m.systems ?? [], rarities: m.rarities ?? [] };
  }

  get attributes(): AttributeGroup[] { return this.options.attributes ?? ROOT.attributes ?? []; }
  attributeGroup(id: string): AttributeGroup | undefined { return this.attributes.find((g) => g.group === id); }
  get checks(): Record<string, CheckDef> { return this.options.checks ?? {}; }
  get abilities(): Ability[] { return abilitiesOf(this.attributes); }
  get skills(): Talent[] { return skillsOf(this.attributes); }

  // A derived attribute's value: the item's own formula, else its group's, with me = the character's values
  // (level, class, and every attribute by id) and this = the attribute itself (Heph 2026-12-09).
  derived(group: string, id: string, me: Record<string, unknown>): number {
    const g = this.attributeGroup(group);
    const item = g?.items.find((x) => x.id === id);
    const src = item?.formula ?? g?.formula;
    if (!g || !item || !src) throw new Error(`${this.name} has no formula for ${group} "${id}"`);
    return formulaNumber(src, { me, this: item, mechanics: this.mechanics });
  }
  // A derived attribute by id alone, from whichever group holds it.
  derivedById(id: string, me: Record<string, unknown>): number {
    const g = this.attributes.find((x) => x.items.some((it) => it.id === id));
    if (!g) throw new Error(`${this.name} has no attribute "${id}"`);
    return this.derived(g.group, id, me);
  }
  get attitudes(): AttitudeRules { return this.options.attitudes ?? ROOT.attitudes!; }
  get attitudeNames(): string[] { return this.attitudes.table.map((r) => r.name); }
  get hands(): HandsRules { return this.options.hands ?? {}; }
  get slots(): SlotDef[] { return this.options.slots ?? []; }
  // The slots that hold weapons, in order: E9's main hand, then off hand.
  get handSlots(): SlotDef[] { return this.slots.filter((s) => s.holds === 'weapon'); }
  // Where armor is worn (E9: one suit), and where worn magic items go (crown, amulet, rings ...).
  get armorSlot(): SlotDef | undefined { return this.slots.find((s) => s.holds === 'armor'); }
  get itemSlots(): SlotDef[] { return this.slots.filter((s) => s.holds === 'item'); }
  slot(id: string): SlotDef | undefined { return this.slots.find((s) => s.id === id); }
  get slotKinds(): Record<string, SlotKind> { return this.options.slotKinds ?? {}; }
  // Whether what a slot holds works there (its kind's "effects"; a slot with no kind: yes).
  slotEffects(slot: SlotDef | undefined): boolean { return !!slot && (!slot.kind || !!this.slotKinds[slot.kind]?.effects); }
  // Whether a slot's "accepts" formula lets the item in (no formula: anything).
  accepts(slot: SlotDef | undefined, item: Record<string, unknown>): boolean {
    if (!slot) return false;
    if (!slot.accepts) return true;
    try { return !!this.value(slot.accepts, {}, { item }); } catch { return false; }
  }
  get attacks(): AttacksRules { return this.options.attacks ?? {}; }
  // What an attack's distance is called (rules.json "attacks".bands).
  band(band: { from: number; to: number; throw: string }): string {
    for (const b of this.attacks.bands ?? []) {
      let ok = true;
      if (b.when) { try { ok = !!this.value(b.when, {}, { band }); } catch { ok = false; } }
      if (ok) return fillName(b.format, { from: band.from, to: band.to });
    }
    return '';
  }
  get load(): LoadState[] { return this.options.load ?? []; }
  get ranks(): Record<string, RankDef> { return this.options.ranks ?? {}; }
  get events(): Record<string, string> { return this.options.events ?? {}; }
  get retinue(): RetinueRules { return this.options.retinue ?? {}; }
  get retinueKinds(): RetinueKind[] { return this.retinue.kinds ?? []; }
  // A member's kind; one the rules don't name reads as their first.
  retinueKind(id: string | undefined): RetinueKind | undefined { return this.retinueKinds.find((k) => k.id === id) ?? this.retinueKinds[0]; }
  get creation(): CreationStep[] { return this.options.creation ?? []; }
  // Whether a creation step applies to a character so far (its "when" formula on me).
  get levelup(): LevelStep[] { return this.options.levelup ?? []; }
  get dualclass(): DualClassRules | undefined { return this.options.dualclass; }
  get names(): Required<NameRules> { return { ...PLAIN_NAMES, ...this.options.names }; }
  // A character's or follower's line, e.g. "Level 3 Human Wizard" (rules.json "names"), for me = what the
  // character is to the formulas (meOf; me.origin is its origin id).
  characterName(me: Record<string, unknown>, subtype?: string, form?: string, as: 'character' | 'follower' | 'class' = 'character'): string {
    const choice = this.names[as];
    const format = typeof choice === 'string' ? choice
      : choice.find((c) => { try { return !c.when || !!this.value(c.when, me); } catch { return false; } })?.format ?? '';
    const origin = typeof me.origin === 'string' && this.hasOrigin(me.origin) ? this.getOrigin(me.origin) : undefined;
    const classId = typeof me.class === 'string' ? me.class : '';
    const tokens: NameTokens = {
      level: me.level as number,
      origin: origin ? originLabel(this, origin.id, subtype, form) : '',
      originname: origin?.name,
      subtype: (subtype && origin?.subtypes?.find((s) => s.id === subtype)?.name) || subtype,
      form,
      class: classId && this.hasClass(classId) ? this.getClass(classId).name : ''
    };
    for (const [k, v] of Object.entries(me)) if (typeof v === 'string' || typeof v === 'number') tokens[`me.${k}`] = v;
    return fillName(format, tokens);
  }
  stepApplies(step: { when?: string }, me: Record<string, unknown>): boolean {
    return !step.when || !!formula(step.when, namedScope(this.formulas, me, this.mechanics));
  }
  // An attribute's label by id, from the rules' attribute groups.
  attributeLabel(id: string): string { return this.attributes.flatMap((g) => g.items).find((x) => x.id === id)?.label ?? id; }
  scoreLabel(score: number): string { return (this.options.scores ?? ROOT.scores!).find((r) => r.score === score)?.label ?? ''; }
  get npcTraits(): string[][] { return this.options.npcTraits ?? NPC_TRAITS; }
  get brand(): string { return this.options.brand ?? this.name; }
  get damage(): { types?: string[]; elements?: string[] } { return this.options.damage ?? {}; }

  get bestiary(): BestiaryRules {
    return this.options.bestiary ?? {};
  }

  // The systems whose entries are worked into items (rules "enchants").
  get enchantSystems(): string[] {
    return this.magic.systems.filter((s) => s.enchants).map((s) => s.id);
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
      if (!this.combined.has(id)) this.combined.set(id, combine(id.split('+').map((part) => this.getClass(part)), this.names.classes));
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

  // What holding a roll of this check offers: the ruleset's "modifiers" with the check's own over them.
  modifiers(check?: string): RollModifiers {
    return { ...this.options.modifiers, ...(check ? this.checks[check]?.modifiers : undefined) };
  }

  // The dice of the rules' attack or saving throws (rules.json checks.attack / checks.save).
  throwDice(kind: string): CheckDice {
    const d = this.checks[kind];
    if (!d) throw new Error(`${this.name} has no "${kind}" check`);
    return d;
  }

  // A throw target a bestiary entry lists: as written, or read through the rules' "statThrow" formula (x = the
  // listed target) when an option changes the throw dice.
  statThrow(listed: number): number {
    return this.formulas.statthrow ? this.named('statThrow', {}, listed) : listed;
  }

  // The rules' named formulas (rules.json "formulas"), names case-insensitive.
  get formulas(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.options.formulas ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  }

  hasFormula(name: string): boolean {
    return name.toLowerCase() in this.formulas;
  }

  // A named formula worked out for me (see me()) and x: E9 "melee" for a character, "throw" for x = ability + level.
  named(name: string, me: Record<string, unknown>, x = 0): number {
    const src = this.formulas[name.toLowerCase()];
    if (!src) throw new Error(`${this.name} has no "${name}" formula`);
    return formulaNumber(src, { ...namedScope(this.formulas, me, this.mechanics), x });
  }

  // Any formula text worked out the same way (a load state's "over"), with the named formulas callable.
  formula(src: string, me: Record<string, unknown>, x = 0): number {
    return formulaNumber(src, { ...namedScope(this.formulas, me, this.mechanics), x });
  }

  // A formula's value as it is (a list, a string), with extra names beside me (slot for a pool's "alsofor").
  value(src: string, me: Record<string, unknown>, extra: Record<string, unknown> = {}): unknown {
    return formula(src, { ...namedScope(this.formulas, me, this.mechanics), ...extra });
  }

  // What a character is to the rules' formulas: its scores by id, its level, its class id, that class's kinds and
  // hit die bonus. Anything else the formulas name comes from the rules' own attributes.
  // kindlevel: each class kind at its class's level (all at the character's level unless dual-classed);
  // levelling: the kinds gaining a level in a level-up step; catchup: a second class catching up (no hit die).
  // slots: what fills each of the rules' slots, by id (me.slots.main.reach), false when empty.
  me(classId: ClassId | undefined, scores: Record<string, unknown>, level: number, more: { kindlevel?: Record<string, number>; levelling?: string[]; catchup?: boolean; origin?: string; slots?: Record<string, unknown>; pools?: Record<string, unknown>; retinue?: Record<string, number> } = {}): Record<string, unknown> {
    const cls = classId && this.hasClass(classId) ? this.getClass(classId) : undefined;
    const kinds = cls ? (cls.parts ?? [cls]).map((p) => p.kind) : [];
    return {
      ...scores,
      level,
      class: classId ?? '',
      origin: more.origin ?? '',
      kinds,
      hitdiebonus: cls?.hitDieBonus ?? 0,
      kindlevel: more.kindlevel ?? Object.fromEntries(kinds.map((k) => [k, level])),
      levelling: more.levelling ?? kinds,
      catchup: more.catchup ?? false,
      slots: more.slots ?? Object.fromEntries(this.slots.map((x) => [x.id, false])),
      pools: more.pools ?? {},
      retinue: more.retinue ?? Object.fromEntries(this.retinueKinds.map((k) => [k.id, 0]))
    };
  }

  // A save or attack target from x = ability + level: the rules' "throw" formula (E9 p. 11).
  throw(abilityPlusLevel: number): number {
    return this.named('throw', {}, abilityPlusLevel);
  }

  // Starting hit points ("startinghp"; E9: the hit die's top roll + Con + class bonus).
  startingHp(me: Record<string, unknown>): number {
    return this.named('startinghp', me);
  }

  // "d6+2": the rules' hit die and what each roll adds ("hitbonus").
  hitDieLabel(me: Record<string, unknown>): string {
    const bonus = this.named('hitbonus', me);
    const die = this.mechanics.hitDie ?? '';
    return bonus === 0 ? die : `${die}${bonus > 0 ? '+' : ''}${bonus}`;
  }

  // What a "train" step may pick at this level: the class's list, or any skill.
  trainableAt(cls: CharacterClass, level: number): TalentId[] {
    if (!cls.trainable || cls.anyTalentAt?.includes(level)) return this.skills.map((t) => t.id);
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
  return fillName(rules.names.origin, { origin: o.name, subtype: (subtype && o.subtypes?.find((s) => s.id === subtype)?.name) || subtype, form });
}

const E9 = e9Options as unknown as RulesetOptions;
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
  // A module with errors can't be used (Heph 2026-12-09); the message says where and what.
  const { errors } = validateRules(options);
  if (errors.length) throw new Error(`Ruleset "${options.id}" has ${errors.length === 1 ? 'an error' : `${errors.length} errors`}: ${errors.slice(0, 5).map((e) => `${e.where}: ${e.message}`).join('; ')}`);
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

// disgruntled: the attitudes that make managing the rest of a retinue harder.
export interface AttitudeRules { roll: string; table: { max: number; name: string }[]; direct?: Record<string, string>; disgruntled?: string[] }

// A character's retinue (rules.json "retinue", Heph 2026-12-11: the module defines its kinds). morale = the attribute
// a member's morale save is. Each kind is a group of slots for creatures: count = a formula for how many (by "level":
// members; by "hd": their hit dice added up); direct = the skill that directs them (a Direct button); from = the
// bestiary list they can be taken from ("companions"); roll = they can be rolled on the quick NPC table; wage = they
// draw pay; managed = being over the count, or a disgruntled member, makes managing the rest harder; name = the line
// under a member's name ({hd}; a "level" kind uses names.follower); start = what a new one starts with.
export interface RetinueKind {
  id: string;
  label: string;
  one: string;
  count?: string;
  by?: 'level' | 'hd';
  direct?: string;
  from?: 'companions';
  roll?: boolean;
  wage?: boolean;
  managed?: boolean;
  name?: string;
  about?: string;
  start?: { hp?: number; attitude?: string; wage?: string };
}
export interface RetinueRules {
  morale?: string;
  kinds?: RetinueKind[];
}
export const ATTITUDES: string[] = ROOT.attitudes!.table.map((r) => r.name);
export type Attitude = string;

// The 2d6 attitude roll, by the ruleset's table (rules.json "attitudes").
export function attitudeFromRoll(total: number, a: AttitudeRules = ROOT.attitudes!): Attitude {
  return (a.table.find((r) => total <= r.max) ?? a.table[a.table.length - 1]).name;
}

// The spectrum step (rules.json "modifiers") at which a follower of an attitude is directed (rules.json
// attitudes.direct); morale uses the same step. An attitude the table doesn't name is at the spectrum's worst step.
export function loyaltyStep(attitude: Attitude, a: AttitudeRules = ROOT.attitudes!): string | undefined {
  return a.direct?.[attitude];
}

// Personality traits: roll a d6 for the column, then a d6 for the trait (rules.json "npcTraits").
export const NPC_TRAITS: string[][] = ROOT.npcTraits!;
