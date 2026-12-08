// A bestiary entry as the values a character card shows (Heph 2026-12-08: a creature's printed card has the
// same front as a player's), so the ruleset's own card-front layout draws it. Values a creature doesn't have
// (XP, carry, current HP) stay blank, as on a printout. The back (creature-back) holds the book's text.
import type { Monster, WithRef } from '../../bestiary/bestiary';
import { parseAttacks } from '../../bestiary/creature';
import { ABILITIES } from '../../rules/rules';
import type { Scope } from './values';

// The book's monster data as the bestiary file has it, with the fields the type leaves out.
export type PrintMonster = WithRef<Monster> & { attack?: number; text?: string; skills?: { threshold?: number; list?: string[] } };

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function levelLabel(m: Monster): string {
  const l = m.level;
  if (l === undefined) return '';
  if (Array.isArray(l)) return `Level ${l[0]}-${l[1]}`;
  if (typeof l === 'string') return `Level ${l}`;
  return `Level ${l === 0.5 ? '½' : l}`;
}

// Huge creatures don't fit an index card: they print as a whole page (Heph 2026-12-08).
export function isHuge(m: Monster): boolean {
  return m.kind === 'huge' || /^huge/i.test(m.size);
}

// What a ranged attack looks like in the book's attack line.
const RANGED = /\branged?\b|thrown|\bspit|breath|\bshot\b|\bbow\b|sling/i;

export function creatureScope(m: PrintMonster): Scope {
  const attacks = parseAttacks(m.attacks ?? '');
  const hit = typeof m.attack === 'number' ? m.attack : '';
  const [main, off] = attacks;
  const named = (a: (typeof attacks)[number] | undefined) => (a ? cap(a.name) : '');
  const d = {
    name: m.name,
    title: [levelLabel(m), m.size, m.kind].filter(Boolean).join(' · '),
    xp: '',
    hp: '',
    hpMax: m.hp,
    hitDie: m.level === undefined ? '' : Array.isArray(m.level) ? `${m.level[0]}-${m.level[1]}` : String(m.level === 0.5 ? '½' : m.level),
    defense: m.armor || '—',
    carry: { load: '', capacity: '', encumbered: false, run: m.movement },
    attacks: { melee: hit, ranged: RANGED.test(m.attacks ?? '') ? hit : '' },
    mainName: named(main),
    mainHeavy: false,
    bothHands: false,
    offName: named(off) + (attacks.length > 2 ? ` +${attacks.length - 2} more` : ''),
    offNote: off?.damage ?? '',
    damage: main?.damage ?? '',
    mainDamage: 'main',
    abilities: ABILITIES.map((a) => {
      const save = m.saves?.[a.save.toLowerCase() as keyof NonNullable<Monster['saves']>];
      return { id: a.id, name: a.name, short: a.short, score: m.adjustments ? signed(m.adjustments[a.id] ?? 0) : '', save: a.save, threshold: save ?? '—' };
    }),
    movement: m.movement,
    attackLine: m.attacks,
    behavior: m.behavior ?? '',
    special: [m.abilities, m.feat].filter(Boolean).join(' '),
    skills: m.skills?.list?.length ? `${m.skills.list.map(cap).join(', ')} ${m.skills.threshold ?? ''}+` : '',
    page: m.page ?? '',
    // The book's own words where the bestiary gives them, else the one-line summary.
    text: m.text ?? m.summary
  };
  return { d, frame: { live: false, edit: false } };
}
