import { describe, expect, it } from 'vitest';
import { Character, defaultTalents, equipment, freshState, heldWeapons } from './character';
import { createSheet, readSheet, writeSheet, type Preparation } from './sheet';
import { choiceOf, fillChoice, grantedWeapons, preparedName } from './grants';
import { entriesOf, preparedOf } from './resources';
import { resolveMagic } from '../equipment/equipment';
import { rulesFor } from '../rules/rules';

const abilities = { con: 0, str: 0, dex: 0, int: 2, wis: 0, cha: 0 };
const mm = rulesFor('mm');
const missile = mm.equipment.magic.find((m) => m.grants?.some((g) => g.item === 'magic-missile') && !m.choices);
const ray = mm.equipment.magic.find((m) => m.choices?.length && m.grants?.length);

// Heph 2026-12-11: a prepared spell with the Magic Missile cantrip gives a virtual light ranged weapon.
describe('weapons granted by prepared magic', () => {
  if (!missile || !ray) return it.skip('mm-core without grants', () => {});
  const wizard = () => new Character(createSheet({ rules: 'mm', name: 'W', origin: 'human', classId: 'wizard', abilities, talentBase: defaultTalents(abilities) }), freshState());
  const slots = (c: Character) => entriesOf<Preparation>(c.data.resources, preparedOf(c.rules.getClass(c.classId))!.pool.id);

  it('virtual items are never in the catalog or the gear lists', () => {
    expect(mm.equipment.items.some((i) => i.id === 'magic-missile')).toBe(false);
    expect(mm.gear.weapons.some((w) => w.type === 'Magic Missile')).toBe(false);
  });

  it('a prepared, unspent slot grants one weapon each, with its damage type', () => {
    const c = wizard();
    slots(c).push({ ref: missile.ref, magic: missile.name, circle: missile.circle ?? 1, spent: false });
    slots(c).push({ ref: missile.ref, magic: missile.name, circle: missile.circle ?? 1, spent: false });
    const g = grantedWeapons(c.rules, c.rules.getClass(c.classId), c.data);
    expect(g.length).toBe(2);
    expect(g[0].ranged).toBe(true);
    expect(g[0].name).toMatch(/^Magic Missile \(/);
    expect(new Set(g.map((w) => w.id)).size).toBe(2);
    slots(c)[1].spent = true;
    expect(grantedWeapons(c.rules, c.rules.getClass(c.classId), c.data).length).toBe(1);
  });

  it('a choice sets the damage, and is kept on the sheet', () => {
    const c = wizard();
    const pick = ray.choices![ray.choices!.length - 1];
    slots(c).push({ ref: ray.ref, magic: ray.name, circle: ray.circle ?? 1, spent: false, choice: pick.id });
    const [w] = grantedWeapons(c.rules, c.rules.getClass(c.classId), c.data);
    expect(w.damage).toBe(pick.damage);
    expect(preparedName(ray.name, ray, pick.id)).toBe(`${ray.name} (${pick.name})`);
    const back = readSheet(JSON.parse(JSON.stringify(writeSheet(c.data))));
    expect(entriesOf<Preparation>(back.resources, preparedOf(c.rules.getClass(c.classId))!.pool.id)[0].choice).toBe(pick.id);
  });

  it('can be held, deals its own damage type, and stays held through a save', () => {
    const c = wizard();
    slots(c).push({ ref: missile.ref, magic: missile.name, circle: missile.circle ?? 1, spent: false });
    const w = heldWeapons(c).find((x) => x.id.startsWith('grant:'))!;
    c.data.inventory.equipped.main = w.id;
    const g = equipment(c);
    expect(g.main?.id).toBe(w.id);
    expect(g.damageTypes.toLowerCase()).toContain(String(missile.grants![0].damage).toLowerCase());
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(c.data)))).inventory.equipped.main).toBe(w.id);
    slots(c)[0].spent = true;
    expect(equipment(c).main).toBeUndefined();
  });

  it('fills {choice.<field>} and defaults to the first choice', () => {
    expect(fillChoice('{choice.damage}', { id: 'a', name: 'A', damage: 'fire' })).toBe('fire');
    expect(choiceOf(resolveMagic(ray.ref), undefined)?.id).toBe(ray.choices![0].id);
  });
});
