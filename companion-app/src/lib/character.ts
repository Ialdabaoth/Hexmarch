// The live character: the sheet's permanent values plus what is happening right now,
// such as damage taken and temporary boosts or debuffs. character.hp is current HP and
// character.sheet.hp() is max HP; character.con is Con with effects, character.sheet.con()
// is permanent Con. Recomputed whenever the sheet or the live state changes.

import { roll, rollDie, type Rng } from './dice';
import type { DamagePart } from './checks';
import {
  ABILITIES, TALENTS, NPC_TRAITS, DEFAULT_RULES, rulesFor,
  abilityFromRoll, type AbilityId, type CreationStep, type ClassId, type Origin, type OriginId, type Ruleset, type TalentId
} from '../rules/rules';
import { armorWornOf, defense, gearLoad, handsOf, setHands, slotContents, usesBothHands, weaponDamage, type WeaponItem } from './gear';
import { attackPatterns, type Attack } from './attacks';
import { fillName } from '../rules/names';
import type { Grip, RetinueKind } from '../rules/rules';
import { grantedWeapons } from './grants';
import { Magic, damageTypeName, physicalType } from './magic-effects';
import { dualXpToNext, kindLevels, partLevel, tracks } from './dualclass';
import { CharacterSheet, blankFollower, newId, skillSpec, zeroAbilities, type Abilities, type Follower, type Preparation, type SheetData } from './sheet';
import { levelOf, rollHp, type Monster, type WithRef } from '../bestiary/bestiary';

export { newId, zeroAbilities, blankFollower, type Abilities, type Follower };

export type EffectTarget = AbilityId | TalentId | 'hp';

// A temporary change: "+1 Str" from a potion, "-1 Stealth" from wet boots,
// "+3 hp" of temporary hit points. Talent amounts work like tallies: +1 improves.
export interface Effect {
  label: string;
  target: EffectTarget;
  amount: number;
}

// Saved on the device next to the sheet, but not part of the exported sheet.
export interface LiveState {
  damage: number;
  effects: Effect[];
}

export function freshState(): LiveState {
  return { damage: 0, effects: [] };
}

export class Character {
  readonly sheet: CharacterSheet;
  readonly rules: Ruleset;
  readonly id: string;
  readonly name: string;
  readonly origin: OriginId;
  readonly classId: ClassId;
  readonly level: number;
  readonly xp: number;
  // Current values, with effects applied.
  readonly abilities: Abilities;
  readonly talents: Record<TalentId, number>;
  readonly hpMax: number;
  readonly hp: number;
  // What the magic items worn, wielded and carried are doing.
  readonly magic: Magic;

  constructor(data: SheetData, readonly state: LiveState) {
    const sheet = (this.sheet = new CharacterSheet(data));
    this.rules = sheet.rules();
    this.id = data.id;
    this.name = data.name;
    this.origin = data.origin;
    this.classId = data.class.name;
    this.level = sheet.level();
    this.xp = data.class.xp;
    const bonus = (t: EffectTarget) => state.effects.filter((e) => e.target === t).reduce((s, e) => s + e.amount, 0);
    const magic = (this.magic = Magic.of(this.rules, data.inventory));
    // Scores and skills stay in their groups' ranges; magic can lift an ability past its top, up to the rules'
    // mechanics.abilityMax (E9: past +3, to +6).
    const rules = this.rules;
    const [lo, hi] = rules.attributeGroup(rules.creation.find((x) => x.do === 'roll')?.group ?? '')?.range ?? [-Infinity, Infinity];
    const top = rules.mechanics.abilityMax ?? Infinity;
    this.abilities = Object.fromEntries(
      rules.abilities.map((a) => [a.id, Math.min(top, Math.max(lo, Math.min(hi, sheet.ability(a.id) + bonus(a.id))) + magic.amount(`ability:${a.id}`))])
    ) as Abilities;
    const spec = skillSpec(rules);
    this.talents = Object.fromEntries(
      spec.items.map((t) => [t.id, Math.min(spec.range[1], Math.max(spec.range[0], sheet.talent(t.id) - bonus(t.id) - magic.amount(`talent:${t.id}`)))])
    ) as Record<TalentId, number>;
    this.hpMax = sheet.hp() + magic.amount('hp');
    this.hp = this.hpMax - state.damage + bonus('hp');
  }

  get data(): SheetData {
    return this.sheet.data;
  }
}

// The rules' creation step that does `kind` (rules.json "creation"), from the character's rules or the root's.
export function creationStep(kind: CreationStep['do'], rules: Ruleset = rulesFor(DEFAULT_RULES)): CreationStep | undefined {
  return rules.creation.find((s) => s.do === kind);
}

// Rolls each attribute of the rules' "roll" step (E9: 3d6 in order; an origin's enhanced abilities roll 4d6 and keep
// the best three, deficient ones keep the worst three, pp. 8-9), read through the rules' "scores" table.
export function rollAbilities(o: Origin, rng: Rng = Math.random, rules: Ruleset = rulesFor(DEFAULT_RULES)) {
  const step = creationStep('roll', rules);
  const abilities = {} as Abilities;
  const rolls = {} as Record<AbilityId, number[]>;
  if (!step?.roll) return { abilities, rolls };
  const items = rules.attributeGroup(step.group ?? '')?.items ?? [];
  for (const a of items) {
    const dice = (o.enhanced.includes(a.id) && step.roll.enhanced) || (o.deficient.includes(a.id) && step.roll.deficient) || step.roll.dice;
    const r = roll(dice, rng);
    abilities[a.id] = abilityFromRoll(r.total, rules.options.scores);
    rolls[a.id] = r.groups.flatMap((g) => g.rolls);
  }
  return { abilities, rolls };
}

export function rollOrigin(rules: Ruleset, rng: Rng = Math.random) {
  return rules.rollOrigin((sides) => rollDie(sides, rng));
}

// The rules' "spread" step (E9 skills): each item of the group starts at base, and its `by` attribute's value v moves
// min(max, |v|) of them to up (v > 0) or down (v < 0). The default moves the first ones; the builder lets the player
// pick which.
function spreadOf(rules: Ruleset) {
  const step = creationStep('spread', rules);
  const items = (step?.group && rules.attributeGroup(step.group)?.items) || [];
  return { sp: step?.spread, items };
}

export function defaultTalents(abilities: Abilities, rules: Ruleset = rulesFor(DEFAULT_RULES)): Record<TalentId, number> {
  const { sp, items } = spreadOf(rules);
  const base = {} as Record<TalentId, number>;
  if (!sp) return base;
  const owners = [...new Set(items.map((t) => String(t[sp.by])))];
  for (const owner of owners) {
    const v = abilities[owner] ?? 0;
    const shift = Math.min(sp.max, Math.abs(v));
    items.filter((t) => t[sp.by] === owner).forEach((t, i) => {
      base[t.id] = i < shift ? (v > 0 ? sp.up : sp.down) : sp.base;
    });
  }
  return base;
}

// Checks that a spread matches the scores it comes from.
export function talentSpreadValid(abilities: Abilities, base: Record<TalentId, number>, rules: Ruleset = rulesFor(DEFAULT_RULES)): boolean {
  const { sp, items } = spreadOf(rules);
  if (!sp) return true;
  const owners = [...new Set(items.map((t) => String(t[sp.by])))];
  return owners.every((owner) => {
    const linked = items.filter((t) => t[sp.by] === owner);
    const v = abilities[owner] ?? 0;
    const target = v > 0 ? sp.up : v < 0 ? sp.down : sp.base;
    const moved = linked.filter((t) => base[t.id] === target).length;
    const rest = linked.filter((t) => base[t.id] === sp.base).length;
    return v === 0 ? rest === linked.length : moved === Math.min(sp.max, Math.abs(v)) && moved + rest === linked.length;
  });
}

type Rated = Pick<Character, 'rules' | 'classId' | 'abilities' | 'level'>;

export function hitDieLabel(c: Pick<Character, 'rules' | 'classId' | 'abilities' | 'level'>): string {
  return c.rules.hitDieLabel(meOf(c));
}

// The save that goes with an ability, worked out by the rules' saves formula (rules.json "attributes").
export function saveThreshold(c: Pick<Character, 'rules' | 'abilities' | 'level'> & { magic?: Magic; classId?: ClassId }, ability: AbilityId): number {
  const magic = c.magic?.amount(`save:${ability}`) ?? 0;
  const save = c.rules.attributeGroup('saves')?.items.find((x) => x.ability === ability);
  const me = { ...c.abilities, level: c.level, class: c.classId ?? '' };
  const target = save ? c.rules.derived('saves', save.id, me) : c.rules.throw(c.abilities[ability] + c.level);
  return Math.max(c.rules.mechanics.throwMin, target - magic);
}

// What a character is to the rules' formulas (Ruleset.me): its abilities and skill thresholds by id, level and class.
export function meOf(c: Pick<Character, 'rules' | 'classId' | 'abilities' | 'level'> & { talents?: Record<string, number>; data?: SheetData; origin?: string }): Record<string, unknown> {
  // A dual-classed character's kinds each go by their own class's level (me.kindlevel.fighter).
  const kindlevel = c.data?.class.second ? kindLevels(c.rules, tracks(c.data)) : undefined;
  // Picked and written attributes (a priest's domain) too: me.domain.
  // What fills each slot: me.slots.main.reach (false when empty).
  const slots = c.data ? slotContents(c.rules, c.data.inventory, [...c.data.inventory.weapons, ...grantedWeapons(c.rules, c.rules.getClass(c.classId), c.data)]) : undefined;
  // What each pool holds: me.pools.prepared.spent (a slots pool's prepared and spent counts), me.pools.song.used.
  const pools = c.data ? poolsOf(c.data) : undefined;
  // How many of each retinue kind the character has (by hit dice for a kind counted that way): me.retinue.follower.
  const retinue = c.data ? Object.fromEntries(c.rules.retinueKinds.map((k) => [k.id, c.data!.followers.filter((f) => f.kind === k.id).reduce((n, f) => n + (k.by === 'hd' ? f.hitDice : 1), 0)])) : undefined;
  return c.rules.me(c.classId, { ...c.data?.attributes, ...c.abilities, ...c.talents }, c.level, { ...(kindlevel ? { kindlevel } : {}), origin: c.origin, ...(slots ? { slots } : {}), ...(pools ? { pools } : {}), ...(retinue ? { retinue } : {}) });
}

// A sheet's pools as formulas read them: a slots pool's prepared and spent counts, a counter's used.
function poolsOf(data: SheetData): Record<string, unknown> {
  const cls = data.resources ?? {};
  return Object.fromEntries(Object.entries(cls).map(([id, h]) => {
    if (Array.isArray(h)) {
      const preps = (h as unknown[]).filter((x): x is Preparation => typeof x === 'object' && x !== null && 'spent' in x);
      return [id, { prepared: preps.length, spent: preps.filter((x) => x.spent).length, entries: h.length }];
    }
    return [id, { used: (h as { used?: number }).used ?? 0 }];
  }));
}

// The level of the class a part belongs to: the character's level unless dual-classed.
export function classLevel(c: Pick<Character, 'level'> & { data?: SheetData }, part: string): number {
  return c.data?.class.second ? partLevel(tracks(c.data), part) : c.level;
}

// The rules' "melee" and "ranged" formulas (E9: Str and Dex, and only fighters add their level). Nothing adds to
// attack throws: masterwork and magic go to damage instead (Heph, 2026-10-28).
export function attackThresholds(c: Rated) {
  const me = meOf(c);
  return { melee: c.rules.named('melee', me), ranged: c.rules.named('ranged', me) };
}

export function talentThreshold(c: Pick<Character, 'talents'>, talent: TalentId): number {
  return c.talents[talent];
}

export function effectTargetName(t: EffectTarget): string {
  if (t === 'hp') return 'HP';
  return ABILITIES.find((a) => a.id === t)?.short ?? TALENTS.find((x) => x.id === t)!.name;
}

export function hasExpertise(c: Pick<Character, 'rules' | 'classId'>, talent: TalentId): boolean {
  return c.rules.getClass(c.classId).expertise?.includes(talent) ?? false;
}

// Load against the rules' load states (rules.json "load": E9 encumbered past half the "capacity" formula, burdened
// past all of it). Load counts armor and weapons; the rest of the pack is up to the player. Dash speed is the rules'
// "dash" formula of the load (x). threshold is where the first state starts, for the printed sheet's box.
export function carrying(c: Pick<Character, 'abilities' | 'data' | 'rules'>) {
  const me = c.rules.me(undefined, c.abilities, 0);
  const capacity = c.rules.named('capacity', me);
  const load = gearLoad(c.data.inventory.armor, c.data.inventory.weapons);
  const states = c.rules.load.map((s) => ({ label: s.label, at: c.rules.formula(s.over, me) }));
  const passed = states.filter((s) => load > s.at);
  const threshold = states[0]?.at ?? capacity;
  const dash = c.rules.hasFormula('dash') ? c.rules.named('dash', me, load) : undefined;
  return { capacity, threshold, load, encumbered: passed.length > 0, state: passed.at(-1)?.label, next: states.find((s) => load <= s.at), dash };
}

const twice = (expr: string, yes: boolean) => (yes ? `(${expr})×2` : expr);

// What the character is wearing and wielding, and what that does in a fight, magic
// included. damage is a dice expression; damageTypes says what kind of harm it does.
// What the character can take in hand: the weapons carried, and those its preparations and magic items grant.
export function heldWeapons(c: Pick<Character, 'rules' | 'classId' | 'data'>): WeaponItem[] {
  return [...c.data.inventory.weapons, ...grantedWeapons(c.rules, c.rules.getClass(c.classId), c.data)];
}

export function equipment(c: Character) {
  const inv = c.data.inventory;
  const worn = inv.armor.find((a) => a.id === armorWornOf(c.rules, inv.equipped));
  const hands = handsOf(c.rules, inv.equipped);
  const weapons = heldWeapons(c);
  const main = weapons.find((w) => w.id === hands[0]);
  const off = weapons.find((w) => w.id === hands[1]);
  const bothHands = usesBothHands(c.rules, main, hands);
  // The rules' attacks (lib/attacks.ts): patterns over the slots. An attack whose first weapon isn't the main hand's
  // counts its magic as if that weapon were in the main hand.
  const me = meOf(c);
  const slots = me.slots as Record<string, unknown>;
  const byId = (slot: string) => weapons.find((w) => w.id === (slots[slot] as { id?: string } | false || undefined)?.id);
  const found = attackPatterns(c.rules, me, slots);
  const list = found.length ? found : [{ id: 'unarmed', uses: [], throw: '', from: 1, to: 1, band: '', damage: '{unarmed}', notes: {} }];
  const attacks = list.map((a) => {
    const lead = a.uses.map(byId).find((w) => !!w);
    const magic = lead === main ? c.magic : Magic.of(c.rules, { ...inv, equipped: (() => { const e = { ...inv.equipped }; setHands(c.rules, e, [lead?.id ?? '', '']); return e; })() });
    const names = a.uses.map((u) => byId(u)?.name).filter((x): x is string => !!x);
    return { ...a, lead, names, ...attackDamage(c, me, slots, magic, a, lead) };
  });
  const first = attacks[0];
  const set = c.magic.setDefense()?.amount ?? 0;
  return {
    worn,
    defense: Math.max(set, defense(c.rules, worn) + c.magic.amount('defense')),
    main,
    off: bothHands ? undefined : off,
    bothHands,
    // Every attack the hands can make, nearest first; the first is the card's damage roll.
    attacks,
    damageParts: first.damageParts,
    damage: first.damage,
    damageTypes: first.damageTypes
  };
}

// The damage of one attack: its damage dice with each slot's weapon's own damage put in, and magic.
function attackDamage(c: Character, me: Record<string, unknown>, slots: Record<string, unknown>, magic: Magic, a: Attack, lead: WeaponItem | undefined) {
  const attack = a.throw === 'ranged' ? 'ranged' : 'melee';
  const kind = (magic.damageTypes() ?? [lead?.damage ?? physicalType(lead)]).map(damageTypeName).join(' or ');
  const extra = magic.extraDamage(attack).map((x) => ({ ...x, type: x.types.map(damageTypeName).join(' or ') }));
  // A firearm-style "equal" effect deals the weapon's damage again: the roll counts twice.
  const equal = extra.filter((x) => x.dice === 'equal');
  // Bonus dice from magic, rolled apart from the weapon's own (a keen blade's too).
  const dice = extra.filter((x) => x.dice !== 'equal');
  const bonus = magic.amount('damage', attack);
  const add = (f: string) => c.rules.formula(f, me);
  const weapons = heldWeapons(c);
  const tokens = Object.fromEntries([
    ...c.rules.handSlots.map((s) => {
      const held = slots[s.id] as { id?: string; grip?: Grip } | false;
      const w = held ? weapons.find((x) => x.id === held.id) : undefined;
      return [s.id, w ? weaponDamage(c.rules, w, held ? held.grip ?? 'one' : 'one', add) : ''];
    }),
    ['unarmed', weaponDamage(c.rules, undefined, 'one', add)]
  ]);
  const base = fillName(a.damage, tokens) + (bonus ? `${bonus > 0 ? '+' : ''}${bonus}` : '');
  return {
    // The same, kind by kind, for rolling.
    damageParts: [
      { expression: base, type: kind, ...(equal.length ? { equal: equal.map((x) => x.type) } : {}) },
      ...dice.map((x) => ({ expression: x.dice, type: x.type, bonus: true }))
    ] as DamagePart[],
    damage: twice(base + dice.map((x) => `+${x.dice}`).join(''), equal.length > 0),
    damageTypes: [kind, ...equal.map((x) => `equal ${x.type}`), ...dice.map((x) => `${x.dice} ${x.type}`)].join(', ')
  };
}

// Experience needed for the next level: more than the current level (E9 2E, Compendium 2E
// p. 5). A combined class gains a level in every one of its classes at once, so it pays
// two or three times as much (p. 12).
// Dual-classing: a catching-up second class pays its own track (dualclass.ts).
export function xpToNext(c: Rated & { data?: SheetData }): number {
  if (c.data?.class.second) return dualXpToNext(c.rules, c.data);
  const cls = c.rules.getClass(c.classId);
  return (c.level + 1) * (cls.parts?.length ?? 1);
}

// Personality traits: a d6 picks the column, a d6 the trait, until a column comes up twice (the ruleset's table).
export function rollTraits(rng: Rng = Math.random, table: string[][] = NPC_TRAITS): string[] {
  const traits: string[] = [];
  const used = new Set<number>();
  while (true) {
    const col = rollDie(table.length, rng) - 1;
    if (used.has(col)) break;
    used.add(col);
    const trait = table[col][rollDie(table[col].length, rng) - 1];
    if (!traits.includes(trait)) traits.push(trait);
  }
  return traits;
}

// A beast companion from the bestiary: its book level, ability adjustments and a rolled hit point total.
// The retinue kind taken from the bestiary's companions (MM beast companions), if the rules have one.
export function companionKind(rules: Ruleset): RetinueKind | undefined {
  return rules.retinueKinds.find((k) => k.from === 'companions');
}

// The line under a retinue member's name: its kind's "name" ({hd}) for a kind counted by hit dice, else the rules'
// follower name ("Level 2 Human Fighter").
export function memberLine(rules: Ruleset, f: Follower): string {
  const k = rules.retinueKind(f.kind);
  if (k?.by === 'hd') return fillName(k.name ?? rules.names.beast, { hd: f.hitDice });
  return rules.characterName(rules.me(f.classId, {}, f.level, { origin: f.origin }), undefined, undefined, 'follower');
}

export function beastFollower(rules: Ruleset, m: WithRef<Monster>, rng: Rng = Math.random): Follower {
  const hp = rollHp(m.hp, rng);
  return { ...blankFollower(rules, companionKind(rules)?.id), name: m.name, ref: m.ref, abilities: { ...zeroAbilities(), ...m.adjustments }, hitDice: levelOf(m) ?? 1, hpMax: hp, hp };
}

// One-roll minion (p. 258), from the ruleset's quick NPC table.
export function quickFollower(rules: Ruleset, rng: Rng = Math.random): Follower {
  const row = rules.rollQuickNpc((sides) => rollDie(sides, rng));
  const abilities = zeroAbilities();
  for (const p of row.primes) abilities[p] = 1;
  const hp = rules.startingHp(rules.me(row.classId, abilities, 1));
  return {
    ...blankFollower(rules, rules.retinueKinds.find((k) => k.roll)?.id),
    name: `${rules.getOrigin(row.origin).name} ${rules.getClass(row.classId).name}`,
    classId: row.classId,
    origin: row.origin,
    abilities,
    hpMax: hp,
    hp,
    traits: rollTraits(rng, rules.npcTraits)
  };
}
