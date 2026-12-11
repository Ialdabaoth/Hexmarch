import { describe, expect, it } from 'vitest';
import { defaultLoadout, setHands, slotContents, weaponDamage, type Equipped, type WeaponItem, handsOf, fitsOffHand, gearLoad, grips, magicFormOf, newWeapon, parseKit, slotsFor, usesBothHands, type CarriedItem } from './gear';
import { Character, carrying, defaultTalents, equipment, freshState, meOf } from './character';
import { createSheet, readSheet } from './sheet';
import { attackPatterns } from './attacks';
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
    expect(weaponDamage(mm, sword, 'one', () => 1)).toBe('d6+1');
    expect(weaponDamage(mm, sword, 'two', () => 1)).toBe('2d6');
    expect(weaponDamage(mm, dagger, 'one', () => 1)).toBe('d6');
    expect(weaponDamage(mm, newWeapon(mm, 'Greatsword'), 'two', () => 1)).toBe('2d6+1');
    expect(weaponDamage(mm, newWeapon(mm, 'Longbow'), 'two', () => 3)).toBe('2d6');
    expect(weaponDamage(mm, { ...dagger, bonus: 1 }, 'one', () => 0)).toBe('d6+1');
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
    const show = (main?: WeaponItem, off?: WeaponItem, both = false) => {
      const weapons = [main, off].filter((x): x is WeaponItem => !!x);
      const equipped: Equipped = {};
      setHands(e9, equipped, [main?.id ?? '', both ? main?.id ?? '' : off?.id ?? '']);
      const slots = slotContents(e9, { armor: [], weapons, items: [], equipped });
      const typeIn = (u: string) => weapons.find((x) => x.id === (slots[u] as { id: string }).id)?.type;
      return attackPatterns(e9, e9.me(undefined, {}, 1, { slots }), slots).map((a) => `${a.uses.map(typeIn).join('+') || 'none'} ${a.damage} ${a.band}`);
    };
    // Two melee weapons strike together; a lone weapon, or one with a shield, alone.
    expect(show(w('Longsword'), w('Dagger'))).toEqual(['Longsword+Dagger {main}+d6 adjacent']);
    expect(show(w('Longsword'), w('Shield'))).toEqual(['Longsword {main} adjacent']);
    // A spear with a dagger strikes together adjacent, and the spear alone out to its reach.
    expect(show(w('Spear'), w('Dagger'))).toEqual(['Spear+Dagger {main}+d6 adjacent', 'Spear {main} 2 paces']);
    expect(show(w('Spear'), undefined, true)).toEqual(['Spear {main} up to 2 paces']);
    expect(show(w('Pike'), undefined, true)).toEqual(['Pike {main} up to 3 paces']);
    // A melee weapon and a ranged one never combine.
    expect(show(w('Longsword'), w('Light Crossbow'))).toEqual(['Longsword {main} adjacent', 'Light Crossbow {off} range 10']);
    // Two ranged weapons do, at the shorter range; the longer shoots alone past it.
    expect(show(w('Crossbow'), w('Light Crossbow'))).toEqual(['Crossbow+Light Crossbow {main}+d6 range 10', 'Crossbow {main} range 15']);
    // Bare-handed with a dagger in the off hand: the hand and the dagger together.
    expect(show(undefined, w('Dagger'))).toEqual(['Dagger {unarmed}+d6 adjacent']);
    expect(show(undefined, undefined)).toEqual(['none {unarmed} adjacent']);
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
  it('checks each slot names a slot kind the rules have, from a source the app knows', async () => {
    const { validateRules } = await import('../rules/validate');
    const { errors } = validateRules({ ...e9.options, slotKinds: { ...e9.slotKinds, odd: { source: 'nowhere' as 'items' } }, slots: [...e9.slots, { id: 'y', label: 'Y', kind: 'wieldd' }] });
    const text = errors.map((e) => `${e.where}: ${e.message}`).join('\n');
    expect(text).toMatch(/slotKinds › odd/);
    expect(text).toMatch(/slots › y: no slot kind "wieldd"; did you mean "wielded"/);
  });
  it('counts each retinue kind for formulas, and checks the kinds (me.retinue)', async () => {
    const { validateRules } = await import('../rules/validate');
    const s = createSheet({ name: 'R', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
    const { blankFollower } = await import('./sheet');
    s.followers.push(blankFollower(e9, 'follower'), blankFollower(e9, 'follower'));
    const me = meOf(new Character(s, freshState()));
    expect(e9.value('me.retinue.follower', me)).toBe(2);
    const k = e9.retinueKinds[0];
    const text = validateRules({ ...e9.options, retinue: { ...e9.retinue, kinds: [k, { ...k, count: 'folowers()' }] } }).errors.map((x) => `${x.where}: ${x.message}`).join('\n');
    expect(text).toMatch(/retinue › follower: two retinue kinds/);
    expect(text).toMatch(/retinue › follower › count/);
  });
  it('lets formulas read what fills each slot (me.slots)', () => {
    const s = createSheet({ name: 'F', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
    const c = new Character(s, freshState());
    const me = meOf(c);
    const sword = s.inventory.weapons.find((w) => w.id === s.inventory.equipped.main)!;
    expect(c.rules.value('me.slots.main.name', me)).toBe(sword.name);
    expect(c.rules.value('me.slots.crown', me)).toBe(false);
    expect(c.rules.value("me.slots.off and me.slots.off.shield", me)).toBe(true);
  });
});
