// A bestiary entry as the values a character card shows (Heph 2026-12-08: a creature's printed card has the
// same front as a player's), so the ruleset's own card-front layout draws it. Values a creature doesn't have
// (XP, carry, current HP) stay blank, as on a printout. The back (creature-back) holds the book's text.
import { isRanged, type Monster, type WithRef } from '../../bestiary/bestiary';
import { parseAttacks } from '../../bestiary/creature';
import { ABILITIES, type Ruleset } from '../../rules/rules';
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

export function creatureScope(m: PrintMonster, rules: Ruleset): Scope {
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
    attacks: { melee: hit, ranged: isRanged(m.attacks ?? '', rules) ? hit : '' },
    mainName: named(main),
    mainHeavy: false,
    bothHands: false,
    offName: named(off) + (attacks.length > 2 ? ` +${attacks.length - 2} more` : ''),
    offNote: off?.damage ?? '',
    slotAttacks: { off: { id: 0, damage: '', band: '' } },
    damage: main?.damage ?? '',
    mainDamage: 'main',
    // The rules' groups, as a character's card reads them: each ability with its save (rules.json "attributes").
    groups: { abilities: ABILITIES.map((a) => {
      const saveId = a.save.toLowerCase();
      const save = m.saves?.[saveId as keyof NonNullable<Monster['saves']>];
      return { id: a.id, label: a.name, short: a.short, shown: m.adjustments ? signed(m.adjustments[a.id] ?? 0) : '', save: saveId, ref: { save: { id: saveId, label: a.save, shown: save === undefined ? '—' : `${save}+` } } };
    }) },
    abilities: ABILITIES.map((a) => {
      const save = m.saves?.[a.save.toLowerCase() as keyof NonNullable<Monster['saves']>];
      return { id: a.id, name: a.name, short: a.short, score: m.adjustments ? signed(m.adjustments[a.id] ?? 0) : '', save: a.save, threshold: save ?? '—' };
    }),
    movement: m.movement,
    attackLine: m.attacks,
    behavior: m.behavior ?? '',
    special: [m.abilities, m.feat].filter(Boolean).join(' '),
    // One Skills box with the shared threshold, and the skills it covers beside it (Heph 2026-12-08).
    skills: { threshold: m.skills?.threshold ?? '', list: (m.skills?.list ?? []).map(cap).join(', ') },
    page: m.page ?? '',
    // The book's own words where the bestiary gives them, else the one-line summary.
    text: m.text ?? m.summary
  };
  return { me: d, frame: { live: false, edit: false } };
}

// A creature's text in blocks for a page: paragraphs, and the hit location charts of huge creatures (rows such as
// "3-4 Left Leg 1x [hp]" or "2, 12* Head ½ [hp] + 5 SP") as tables, even when a blank line splits a chart.
export type TextBlock = { kind: 'p'; text: string } | { kind: 'chart'; rows: { roll: string; location: string; hp: string }[] };
const ROW = /^(\d+\*?(?:\s*(?:[-–]|,)\s*\d+\*?)*)\s+(.+?)\s+([\d½¼][^]*(?:hp|SP)[^]*)$/;

export function textBlocks(text: string): TextBlock[] {
  const out: TextBlock[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    let lines: string[] = [];
    const flush = () => { if (lines.length) out.push({ kind: 'p', text: lines.join('\n') }); lines = []; };
    for (const line of para.split('\n')) {
      const m = ROW.exec(line.trim());
      if (!m) { lines.push(line); continue; }
      flush();
      const last = out[out.length - 1];
      const row = { roll: m[1], location: m[2], hp: m[3] };
      if (last?.kind === 'chart') last.rows.push(row);
      else out.push({ kind: 'chart', rows: [row] });
    }
    flush();
  }
  return out.filter((b) => b.kind === 'chart' || b.text.trim());
}
