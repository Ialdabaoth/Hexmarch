import { describe, expect, it } from 'vitest';
import { damage, defaultLoadout, strikes, type WeaponItem, handsOf, fitsOffHand, gearLoad, grips, magicFormOf, newWeapon, parseKit, slotsFor, usesBothHands, type CarriedItem } from './gear';
import { Character, carrying, defaultTalents, equipment, freshState } from './character';
import { createSheet, readSheet } from './sheet';
import { rulesFor } from '../rules/rules';

const mm = rulesFor('mm');
const e9 = rulesFor('e9');
const a = { con: 0, str: 2, dex: 1, int: 0, wis: 0, cha: 0 };

describe('gear', () => {
  it('turns a class kit into armor, weapons and plain items', () => {
    const kit = parseKit(mm, 'Longsword, heavy armor, shield, two daggers, dungeoneer\'s kit');
    expect(kit.armor.map((x) => x.type)).toEqual(['heavy']);
    expect(kit.weapons.map((w) => w.type)).toEqual(['Longsword', 'Shield', 'Dagger', 'Dagger']);
    expect(kit.items.map((i) => [i.ref, i.name, i.qty])).toEqual([['mm:dungeoneers-kit', "Dungeoneer's kit", 1]]);
    expect(kit.weapons.map((w) => w.ref)).toEqual(['mm:longsword', 'mm:shield', 'mm:dagger', 'mm:dagger']);
    expect(kit.armor[0].ref).toBe('mm:heavy-armor');
  });

  it('starts a warrior in armor with sword and shield', () => {
    const s = createSheet({ name: 'W', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
    const g = equipment(new Character(s, freshState()));
    expect(g.worn?.type).toBe('heavy');
    expect(g.defense).toBe(3);
    expect(g.main?.type).toBe('Longsword');
    expect(g.off?.shield).toBe(true);
    expect(g.damage).toBe('d6+2');
  });

  it('works out damage by size and hands', () => {
    const sword = newWeapon(mm, 'Longsword');
    const dagger = newWeapon(mm, 'Dagger');
    expect(damage(mm, sword, undefined, false, () => 1)).toBe('d6+1');
    expect(damage(mm, sword, undefined, true, () => 1)).toBe('2d6');
    expect(damage(mm, sword, dagger, false, () => 1)).toBe('d6+1+d6');
    expect(damage(mm, newWeapon(mm, 'Greatsword'), undefined, true, () => 1)).toBe('2d6+1');
    expect(damage(mm, newWeapon(mm, 'Longbow'), undefined, true, () => 3)).toBe('2d6');
    expect(damage(mm, { ...dagger, bonus: 1 }, undefined, false, () => 0)).toBe('d6+1');
  });

  it('takes one hand for light weapons and shields, two for heavy, either for medium', () => {
    const shield = newWeapon(mm, 'Shield');
    const sword = newWeapon(mm, 'Longsword');
    const great = newWeapon(mm, 'Greatsword');
    expect(grips(mm, shield)).toEqual(['one']);
    expect(grips(mm, newWeapon(mm, 'Dagger'))).toEqual(['one']);
    expect(grips(mm, great)).toEqual(['two']);
    expect(grips(mm, sword)).toEqual(['one', 'two']);
    expect(usesBothHands(mm, great, [great.id, ''])).toBe(true);
    expect(usesBothHands(mm, sword, [sword.id, sword.id])).toBe(true);
    expect(usesBothHands(mm, sword, [sword.id, shield.id])).toBe(false);
    expect(fitsOffHand(mm, great, [great.id, ''], shield)).toBe(false);
    expect(fitsOffHand(mm, sword, [sword.id, ''], shield)).toBe(true);
    expect(fitsOffHand(mm, sword, [sword.id, ''], newWeapon(mm, 'Longsword'))).toBe(false);
  });

  it('strikes once per distance the hands cover (Heph 2026-12-11)', () => {
    // e9-core's reach is the 2E book's (polearm 2 paces, reach 3).
    const e9 = rulesFor('e9');
    const w = (t: string) => newWeapon(e9, t);
    const show = (main?: WeaponItem, off?: WeaponItem, both = false) => strikes(e9, main, off, both).map((s) => `${s.main?.type ?? 'none'}${s.off ? `+${s.off.type}` : ''} ${s.band}`);
    // Two melee weapons strike together; a lone weapon, or one with a shield, alone.
    expect(show(w('Longsword'), w('Dagger'))).toEqual(['Longsword+Dagger adjacent']);
    expect(show(w('Longsword'), w('Shield'))).toEqual(['Longsword adjacent']);
    // A spear with a dagger strikes together adjacent, and the spear alone out to its reach.
    expect(show(w('Spear'), w('Dagger'))).toEqual(['Spear+Dagger adjacent', 'Spear 2 paces']);
    expect(show(w('Spear'), undefined, true)).toEqual(['Spear up to 2 paces']);
    expect(show(w('Pike'), undefined, true)).toEqual(['Pike up to 3 paces']);
    // A melee weapon and a ranged one never combine.
    expect(show(w('Longsword'), w('Light Crossbow'))).toEqual(['Longsword adjacent', 'Light Crossbow range 10']);
    // Two ranged weapons do, at the shorter range; the longer shoots alone past it.
    expect(show(w('Crossbow'), w('Light Crossbow'))).toEqual(['Crossbow+Light Crossbow range 10', 'Crossbow range 15']);
  });

  it('holds a lone medium weapon two-handed to start', () => {
    const kit = parseKit(mm, 'Quarterstaff, medium armor');
    expect(handsOf(mm, defaultLoadout(mm, kit.armor, kit.weapons))).toEqual([kit.weapons[0].id, kit.weapons[0].id]);
  });

  it('counts armor, heavy weapons, shields and polearms toward the load', () => {
    const kit = parseKit(mm, 'Halberd, medium armor, shield, dagger');
    expect(gearLoad(kit.armor, kit.weapons)).toBe(2 + 2 + 1);
    const s = createSheet({ name: 'W', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
    const carry = carrying(new Character(s, freshState()));
    expect(carry).toMatchObject({ capacity: 8, threshold: 4, load: 4, encumbered: false, dash: 20, next: { label: 'encumbered', at: 4 } });
    // Past half the capacity: the rules' first load state, and the dash formula slows.
    s.inventory.armor.push({ ...s.inventory.armor[0], id: 'spare' });
    expect(carrying(new Character(s, freshState()))).toMatchObject({ encumbered: true, state: 'encumbered', dash: 10 });
  });

  it('reads armor named as the equipment file names it (E9 2E kits)', () => {
    const e9 = rulesFor('e9');
    for (const [kit, type, name] of [['Plate armor', 'heavy', 'Plate Armor'], ['Leather', 'light', 'Leather'], ['Chainmail', 'medium', 'Chainmail']]) {
      const k = parseKit(e9, kit);
      expect(k.armor.map((x) => [x.type, x.name]), kit).toEqual([[type, name]]);
      expect(k.items, kit).toEqual([]);
    }
  });

  it('prefers a melee weapon in the main hand', () => {
    const kit = parseKit(mm, 'Light crossbow, two daggers, light armor');
    const wielded = handsOf(mm, defaultLoadout(mm, kit.armor, kit.weapons));
    expect(wielded.map((id) => kit.weapons.find((w) => w.id === id)?.type)).toEqual(['Dagger', 'Dagger']);
  });

  it('upgrades version 1 armor and weapons', () => {
    const s = createSheet({ name: 'Old', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
    const v1 = JSON.parse(JSON.stringify(s));
    v1.version = 1;
    v1.inventory.armor = { rating: 2, worn: 'Chain shirt' };
    v1.inventory.weapons = [
      { name: 'Longsword', damage: 'd6+2', range: 'melee' },
      { name: 'Sling', damage: 'd6', range: 'ranged' }
    ];
    delete v1.inventory.worn;
    delete v1.inventory.wielded;
    const back = readSheet(v1);
    expect(back.inventory.armor).toMatchObject([{ name: 'Chain shirt', type: 'medium' }]);
    expect(back.inventory.equipped.armor).toBe(back.inventory.armor[0].id);
    expect(back.inventory.weapons[0]).toMatchObject({ type: 'Longsword', size: 'medium' });
    expect(back.inventory.weapons[1]).toMatchObject({ name: 'Sling', ranged: true });
    expect(back.inventory.equipped.main).toBe(back.inventory.weapons[0].id);
  });

  it('round-trips worn and wielded items', () => {
    const s = createSheet({ name: 'W', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
    expect(readSheet(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe('worn magic slots', () => {
  it('puts rings on either hand and other forms in their one slot', () => {
    expect(slotsFor(mm, 'ring')).toEqual(['ringL', 'ringR']);
    expect(slotsFor(mm, 'amulet')).toEqual(['amulet']);
    expect(slotsFor(mm, 'crown')).toEqual(['crown']);
    expect(slotsFor(mm, 'belt')).toEqual(['belt']);
    expect(slotsFor(mm, 'boots')).toEqual(['boots']);
  });
  it('leaves wondrous items, potions and plain gear out of the worn slots', () => {
    expect(slotsFor(mm, 'wondrous')).toEqual([]);
    expect(slotsFor(mm, 'potion')).toEqual([]);
    expect(slotsFor(mm, undefined)).toEqual([]);
  });
  it('reads the form from the dweomer a carried item holds', () => {
    const ring = { id: 'a', name: 'Ring of Protection', qty: 1, enchantment: { name: 'Ring of Protection', ref: 'mm:ring-of-protection' } } as CarriedItem;
    const plain = { id: 'b', name: 'Rope', qty: 1 } as CarriedItem;
    expect(magicFormOf(ring)).toBe('ring');
    expect(magicFormOf(plain)).toBeUndefined();
  });
});

// Heph 2026-12-11: the rules module decides the slots and what each accepts; the app only fills them.
describe('hand slots from the rules (rules.json "slots")', () => {
  it('e9-core: the main hand takes anything but a shield, the off hand a shield or a light melee weapon', async () => {
    const { fitsMainHand } = await import('./gear');
    expect(e9.handSlots.map((s) => s.id)).toEqual(['main', 'off']);
    expect(fitsMainHand(e9, newWeapon(e9, 'Shield'))).toBe(false);
    expect(fitsMainHand(e9, newWeapon(e9, 'Longsword'))).toBe(true);
    const dagger = newWeapon(e9, 'Dagger');
    expect(fitsOffHand(e9, undefined, ['', ''], dagger)).toBe(true);
    expect(fitsOffHand(e9, undefined, ['', ''], newWeapon(e9, 'Longsword'))).toBe(false);
  });
  it('a module can change what a slot accepts', async () => {
    const { registerRuleset } = await import('../rules/rules');
    const { fitsMainHand } = await import('./gear');
    const r = registerRuleset({ ...e9.options, id: 'slots-test', name: 'Slots test', slots: [...e9.slots.map((s) => (s.id === 'off' ? { ...s, accepts: 'item.size != \'heavy\'' } : s))] });
    expect(fitsOffHand(r, undefined, ['', ''], newWeapon(r, 'Longsword'))).toBe(true);
    expect(fitsMainHand(r, newWeapon(r, 'Shield'))).toBe(false);
  });
  it('the validator reads a slot formula', async () => {
    const { validateRules } = await import('../rules/validate');
    const { errors } = validateRules({ ...e9.options, slots: [{ id: 'x', label: 'X', holds: 'weapon', accepts: 'itme.size == 1' }] });
    expect(errors.map((e) => e.where).join()).toMatch(/slots › x/);
  });
});
