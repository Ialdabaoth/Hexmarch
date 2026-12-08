// What a magic card (a module's layout/card-magic.html) shows for one entry (Heph 2026-12-08):
// the name; the type line "Arcane Spell (Aetheric Conjuration)", "Primal Glamour (Wood)", "Divine Miracle (Death
// Blessing)"; the circle, or a dweomer's rarity; the cantrip; the book's full text (the summary until the data has it).
import { RARITIES, type MagicEntry } from '../../equipment/equipment';
import type { Scope } from './values';

const NOUN: Record<string, string> = { arcane: 'Spell', divine: 'Miracle', primal: 'Glamour' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function magicType(e: MagicEntry): string {
  if (e.system === 'dweomer') {
    const from = (e.origins ?? []).map(cap).join('/');
    return `${from ? `${from} ` : ''}Dweomer${e.form ? ` (${cap(e.form)})` : ''}`;
  }
  const tags = (e.tags ?? []).join(' ');
  return `${cap(e.system)} ${NOUN[e.system] ?? 'Magic'}${tags ? ` (${tags})` : ''}`;
}

// The badge: a spell's circle, or a dweomer's rarity as a letter (C, U, R, L), "U-L" when it can be made at several.
export function magicNumber(e: MagicEntry): string {
  if (e.system !== 'dweomer') return e.circle ? String(e.circle) : '';
  const rs = e.rarity ? [e.rarity] : (e.rarities ?? []);
  const letters = RARITIES.filter((r) => rs.includes(r)).map((r) => r[0].toUpperCase());
  return letters.length > 1 ? `${letters[0]}-${letters[letters.length - 1]}` : (letters[0] ?? '');
}

export function magicCardScope(e: MagicEntry): Scope {
  return {
    m: {
      name: e.name,
      type: magicType(e),
      number: magicNumber(e),
      cantrip: e.system === 'arcane' ? (e.cantrip ?? '') : '',
      text: e.text ?? e.summary ?? '',
      page: e.page ?? ''
    }
  };
}

// The icon for an entry's top-left circle: a module's layout/icons/<key>.svg, the first of its tags (lower case) that
// has one, its system, then a dweomer's form. A tag's icon for one system comes first (divine-divination.svg, Heph's
// divine divination symbol, before divination.svg). '' when none has one.
const icons = import.meta.glob<string>('../../../../modules/*/layout/icons/*.svg', { eager: true, query: '?url', import: 'default' });
export function iconKeys(e: MagicEntry): string[] {
  const slug = (k: string) => k.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return [...(e.tags ?? []).flatMap((t) => [`${e.system}-${t}`, t]), e.system, e.form ?? ''].filter(Boolean).map(slug);
}
// `modules`: the layout's modules, its own first; only their icons count (another game's symbols never show up).
// Empty: any module's.
export function magicIcon(e: MagicEntry, files: Record<string, string> = icons, modules: string[] = []): string {
  for (const k of iconKeys(e)) {
    for (const mod of modules.length ? modules : ['[^/]+']) {
      const re = new RegExp(`/modules/${mod}/layout/icons/${k}\\.svg$`);
      const hit = Object.entries(files).find(([p]) => re.test(p));
      if (hit) return hit[1];
    }
  }
  return '';
}

// The same icon as SVG source, drawn inline in the card's line colour (Heph 2026-12-08: symbols the colour of the
// borders): black strokes and fills become var(--card-line).
const iconSources = import.meta.glob<string>('../../../../modules/*/layout/icons/*.svg', { eager: true, query: '?raw', import: 'default' });
export function magicIconSvg(e: MagicEntry, modules: string[] = [], files: Record<string, string> = iconSources): string {
  const src = magicIcon(e, files, modules);
  return src
    .replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>|<!--[^]*?-->/g, '')
    .replace(/\b(stroke|fill)\s*:\s*(#000(?:000)?|black)\b/gi, '$1:var(--card-line,#231f20)')
    .trim();
}
