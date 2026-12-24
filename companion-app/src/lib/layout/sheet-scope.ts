// The named values a layout can show for a character (SHEET_LAYOUT.md section 4): the sheet's four parts
// (stats, gear, knowledge, flavor, as in CHARACTER_FORMAT.md version 4) and the root's derived values
// under d.*. E9 and Materia Mundi keep their own rules engine (rules.ts), so d.* is that engine's
// results as plain data; a root with only derive.json fills d.* from its tables instead.
import { weaponDamage as dice, grips, handsOf, itemLabel, twoHandsOnly, type WeaponItem } from '../gear';
import { byCircle, entriesOf, listEntries, resourcesOf } from '../resources';
import type { SheetView } from '../render';
import { writeParts, type Preparation } from '../sheet';
import { meOf, xpToNext } from '../character';
import { originLabel } from '../../rules/rules';
import { memberLine } from '../character';
import { fillName } from '../../rules/names';
import { preparedName } from '../grants';
import { resolveMagic } from '../../equipment/equipment';

// A preparation's name with the choice it was made with: "Elemental Ray (Scorching Ray)".
const named = (p: Preparation) => preparedName(p.magic, resolveMagic(p.ref), p.choice);
import type { Scope } from './values';

export interface FrameFlags {
  // Current HP and the like (the home screen); printouts leave them blank.
  live: boolean;
  // The card's own editors are wired (the home screen); elsewhere the card is a printout.
  edit: boolean;
}

export function sheetScope(v: SheetView, frame: FrameFlags): Scope {
  const data = v.c.data;
  const inv = data.inventory;
  const g = v.gear;
  const parts = JSON.parse(JSON.stringify(writeParts(data))) as Record<string, unknown>;
  // The class's list and slots pool, held under their ids (empty for a class without prepared magic).
  const prepared = v.prep ? entriesOf<Preparation>(data.resources, v.prep.pool.id) : [];
  // A list known whole prints nothing; one kept in books prints what they hold.
  const book = v.prep && !v.prep.list.all ? listEntries(v.c.rules, v.prep.list, data) : [];

  // Preparations and empty slots together, by circle; filled slots come before empty ones of the same circle.
  const prepLines = [
    ...byCircle(prepared).map(({ entry, i }) => ({ filled: true, i, circle: entry.circle, magic: named(entry), spent: entry.spent })),
    ...v.emptySlots.map((circle) => ({ filled: false, i: -1, circle, magic: '', spent: false }))
  ].sort((a, b) => a.circle - b.circle || Number(!a.filled) - Number(!b.filled));
  const prepRows = frame.edit ? 5 : 6;
  // A "+N more" line takes a row itself, so one extra entry shows in its place.
  const prepShown = prepLines.length <= prepRows + 1 ? prepLines.length : prepRows;
  const blocked = !!v.magicBlockedBy;

  const [mainSlot, offSlot] = v.c.rules.handSlots;
  const hands = handsOf(v.c.rules, inv.equipped);
  const held = (w: WeaponItem) => (hands[0] === w.id ? (hands[1] === w.id || twoHandsOnly(v.c.rules, w) ? mainSlot?.twohanded ?? '' : mainSlot?.short ?? '') : hands[1] === w.id ? offSlot?.short ?? '' : '');
  const weaponDamage = (w: WeaponItem) => (w.shield ? 'shield' : grips(rules, w).map((x) => dice(rules, w, x, (f: string) => rules.formula(f, meOf(v.c)))).filter((d, i, all) => all.indexOf(d) === i).join(' / '));
  const reach = (w: WeaponItem) => (w.ranged ? `range ${w.range}` : [w.reach ? `reach ${w.reach}` : '', w.range ? `thrown ${w.range}` : ''].filter(Boolean).join(', '));
  const rules = v.c.rules;
  const saveIdOf = (id: string): string => {
    const ref = v.groups.flatMap((g) => g.items).find((x) => x.id === id)?.ref?.save;
    return ref?.id ?? '';
  };
  const talentName = (id: string) => v.talents.find((x) => x.id === id)?.name ?? id;

  const d = {
    name: v.c.name,
    // "Notes, feats, spells" in the minimal rich text (lib/richtext.ts), for <hexmarch-rich key="me.notes">.
    notes: v.c.data.notes ?? '',
    title: v.title,
    origin: originLabel(rules, v.c.origin, v.c.data.subtype, v.c.data.form),
    level: v.c.level,
    brand: rules.brand,
    rulesName: rules.name,
    appName: `${__SUITE_NAME__} Companion`,
    xp: v.xp,
    // XP as numbers, for a layout's own XP controls (hexmarch-field key="me.xpNow").
    xpNow: v.c.xp,
    xpNext: xpToNext(v.c),
    hp: v.c.hp,
    hpMax: v.c.hpMax,
    hitDie: v.hitDie,
    defense: g.defense || '—',
    wornName: g.worn?.name ?? '',
    attacks: v.attacks,
    // The sheet's Run Speed box is the ruleset's dash speed.
    carry: { load: v.carry.load, capacity: v.carry.capacity, threshold: v.carry.threshold, encumbered: v.carry.encumbered, run: v.carry.dash, state: v.carry.state ?? (v.carry.next ? `${v.carry.next.label} past ${v.carry.next.at}` : '') },
    // Each rules slot's label, by id (me.slotLabel.main), and whether the off hand holds a shield.
    slotLabel: Object.fromEntries(rules.slots.map((sl) => [sl.id, sl.label ?? sl.id])),
    shield: !!g.off?.shield,
    // The rules' hand slots name what's empty and what a weapon in both hands leaves in the off hand.
    mainName: g.main?.name ?? (v.live ? rules.handSlots[0]?.empty ?? '' : ''),
    mainHeavy: twoHandsOnly(rules, g.main),
    bothHands: g.bothHands,
    offName: g.bothHands ? rules.handSlots[1]?.both ?? '' : g.off?.name ?? (v.live ? rules.handSlots[1]?.empty ?? '' : ''),
    // The off hand's note: a shield, or the word the rules' attack gives it while it attacks with the main hand
    // ("+d6"). A weapon there that attacks on its own (a crossbow beside a sword) has its own roll (me.slotAttacks.off).
    offNote: g.off ? (g.off.shield ? g.off.type : g.attacks.find((a) => offSlot && a.notes[offSlot.id])?.notes[offSlot!.id] ?? '') : '',
    // For each slot, the first attack that uses that slot alone (me.slotAttacks.off: id, damage, band), if it isn't
    // the first attack (the card's main damage roll).
    slotAttacks: Object.fromEntries(rules.slots.map((sl) => {
      const i = g.attacks.findIndex((a, n) => n > 0 && a.uses.length === 1 && a.uses[0] === sl.id && !g.attacks[0].uses.includes(sl.id));
      return [sl.id, i < 0 ? { id: 0, damage: '', band: '' } : { id: i, damage: g.attacks[i].damage, band: g.attacks[i].band }];
    })),
    // Every attack, nearest first (me.attackList: band, names, damage; roll check="damage" key=id).
    attackList: g.attacks.map((a, i) => ({ id: i, band: a.band, names: a.names.join(' + ') || (mainSlot?.empty ?? ''), damage: a.damage, types: a.damageTypes })),
    damage: g.damage,
    // What a damage roll on the card rolls: the main hand's weapon.
    mainDamage: 'main',
    // The rules' attribute groups by id (each group="abilities"), and a group laid out by a declared field as
    // columns (me.columns.skills: one column per ability, its skills underneath).
    // The rules' checks by name, for headings (me.checks.save.dice: "d20").
    checks: rules.checks,
    // Whether any skill is this class's expertise (the "*" note).
    expertise: v.groups.some((g) => g.items.some((a) => a.expert)),
    // Every choice the character made (choice-type groups that fit it: a module's domain or creed), for a layout
    // that shows them without naming the module's groups.
    choices: v.groups.filter((g) => g.type === 'choice').flatMap((g) => g.items),
    // A group whose "when" doesn't fit this character (the priest's faith) is there but empty.
    groups: {
      ...Object.fromEntries(rules.attributes.map((g) => [g.group, []])),
      ...Object.fromEntries(v.groups.map((g) => [g.group, g.items.map((a) => ({ ...a, label: a.label + (a.expert ? '*' : '') }))])),
    },
    columns: Object.fromEntries(
      v.groups.filter((g) => g.by).map((g) => {
        const by = g.by!;
        const heads = [...new Map(g.items.map((a) => [a.ref[by]?.id ?? '', a.ref[by]])).values()];
        return [g.group, heads.map((h) => ({ ...(h ?? { id: '', label: '', short: '', shown: '' }), items: g.items.filter((a) => (a.ref[by]?.id ?? '') === (h?.id ?? '')).map((a) => ({ ...a, label: a.label + (a.expert ? '*' : '') })) }))];
      })
    ),
    // The same, by id, for a form that puts each ability or talent in its own place (me.ab.con.save, me.tal.lore.threshold).
    // Each carries its own id, for a roll in that place (hexmarch-roll check="skill" key="me.tal.lore.id").
    // saveId: the save attribute's id, for a roll in that place (hexmarch-roll check="save" key="me.ab.con.saveId");
    // save is its name.
    ab: Object.fromEntries(v.abilities.map((a) => [a.id, { id: a.id, name: a.name, score: a.score, save: a.save, saveId: saveIdOf(a.id), threshold: a.threshold }])),
    tal: Object.fromEntries(v.talents.map((t) => [t.id, { id: t.id, name: t.name, threshold: t.threshold, expert: !!t.expert }])),
    abilities: v.abilities.map((a) => ({ id: a.id, name: a.name, short: a.short, score: a.score, save: a.save, threshold: a.threshold })),
    talents: v.talents.map((t) => ({ id: t.id, name: t.name, label: t.name + (t.expert ? '*' : ''), threshold: t.threshold, use: t.use, ability: t.ability })),
    talentColumns: v.abilities
      .filter((a) => v.talents.some((t) => t.ability === a.id))
      .map((a) => ({ id: a.id, talents: v.talents.filter((t) => t.ability === a.id).map((t) => ({ id: t.id, label: t.name + (t.expert ? '*' : ''), threshold: t.threshold })) })),
    // text: the book's own words where the rules give them (Heph 2026-12-08), else the summary.
    features: v.features.map((f) => ({ name: f.name, summary: f.summary, text: f.text ?? f.summary })),
    feats: v.levels.filter((l) => l.feat).map((l) => ({ level: l.level, feat: l.feat })),
    levels: v.levels.map((l) => ({ level: l.level, start: l.level === 1, hp: l.hp, trained: l.training.length ? `Trained ${l.training.map(talentName).join(', ')}` : '', feat: l.feat ?? '' })),
    cls: { name: v.cls.name, line: rules.characterName({ ...meOf(v.c), class: v.cls.id }, undefined, undefined, 'class') || v.cls.name, book: v.cls.book ?? rules.name, page: v.cls.page, martial: v.cls.martial ?? '' },
    // Empty for a class without prepared magic.
    magic: { prepared: v.prep ? `${v.prep.pool.label}s` : '', book: v.prep?.list.label ?? '' },
    // "yes" when the class keeps any lists or pools (rules "resources"), for a layout's hexmarch-if.
    resources: { any: resourcesOf(v.cls) ? 'yes' : '' },
    magicBlocked: blocked,
    prepLines: prepLines.slice(0, prepShown).map((l) => ({
      ...l,
      tag: v.circle(l.circle),
      empty: !l.filled,
      magic: l.magic || '—',
      text: l.filled ? `${l.spent ? '☒' : '☐'} ${v.circle(l.circle)} ${l.magic}` : `☐ ${v.circle(l.circle)}`,
      // A filled preparation can't be cast while blocked, but a spent one can still be prepared again.
      off: l.filled ? !l.spent && blocked : blocked
    })),
    prepMore: prepLines.length > prepShown ? `+${prepLines.length - prepShown} more` : '',
    cardItems: inv.items.slice(0, 5).map((i) => ({ label: itemLabel(i) })),
    cardItemsMore: inv.items.length > 5 ? `+${inv.items.length - 5} more` : '',
    // What each worn slot holds, by slot id (me.worn.ringR).
    worn: Object.fromEntries(v.c.rules.itemSlots.map((s) => [s.id, inv.items.find((i) => i.id === inv.equipped[s.id])?.name ?? ''])),
    equipped: v.c.rules.itemSlots.map((s) => ({ id: s.id, label: s.label, name: inv.items.find((i) => i.id === inv.equipped[s.id])?.name ?? '' })),
    // The same, by slot id, for a form that puts each slot in its own place (me.slot.ringR.id opens its picker).
    slot: Object.fromEntries(v.c.rules.itemSlots.map((s) => [s.id, { id: s.id, label: s.label, name: inv.items.find((i) => i.id === inv.equipped[s.id])?.name ?? '' }])),
    weapons: inv.weapons.map((w) => ({
      label: w.name + (held(w) ? ` (${held(w)})` : ''),
      damage: weaponDamage(w),
      info: w.size + (reach(w) ? `, ${reach(w)}` : ''),
      hit: w.shield ? '' : `${w.ranged ? v.attacks.ranged : v.attacks.melee}+`
    })),
    magicItems: v.magic.map((m) => ({ source: m.source, text: m.text })),
    items: inv.items.map((i) => ({ label: itemLabel(i) })),
    prepared: byCircle(prepared).map(({ entry: p }) => ({ box: p.spent ? '☒' : '☐', circle: v.circle(p.circle), magic: named(p) })),
    book: byCircle(book).map(({ entry: b }) => ({ circle: v.circle(b.circle), magic: b.magic })),
    followers: data.followers.map((f) => ({
      name: f.name,
      kind: memberLine(rules, f),
      hpMax: f.hpMax,
      attitude: f.attitude,
      notes: [f.traits.join(', '), f.notes].filter(Boolean).join('. ')
    }))
  };
  return { stats: parts.stats, gear: parts.gear, knowledge: parts.knowledge, flavor: parts.flavor, me: d, frame: { ...frame } };
}
