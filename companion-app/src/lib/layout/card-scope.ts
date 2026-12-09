// What a magic card (a module's layout/card-magic.html) shows for one entry (Heph 2026-12-08):
// the name; the type line "Arcane Spell (Aetheric Conjuration)", "Primal Glamour (Wood)", "Divine Miracle (Death
// Blessing)"; the circle, or a dweomer's rarity; the cantrip; the book's full text (the summary until the data has it).
import type { MagicEntry } from '../../equipment/equipment';
import type { Ruleset } from '../../rules/rules';
import type { Scope } from './values';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// The type line, from the ruleset's own card line for the system (rules.json magic.systems[].card): {name}, {noun},
// {tags}, {form}, {origins} (the systems a dweomer can come from). Empty parts drop out with their brackets.
export function magicType(e: MagicEntry, rules: Ruleset): string {
  const sys = rules.magicSystem(e.system);
  const vars: Record<string, string> = {
    name: sys?.name ?? cap(e.system),
    noun: sys?.noun ?? '',
    tags: (e.tags ?? []).join(' '),
    form: e.form ? cap(e.form) : '',
    origins: (e.origins ?? []).map((o) => rules.magicSystem(o)?.name ?? cap(o)).join('/')
  };
  return (sys?.card ?? '{name} {noun} ({tags})')
    .replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// The badge: the circle, or for a system the rules list by rarity, the rarity's letter (rules.json magic.rarities),
// "U-L" when it can be made at several.
export function magicNumber(e: MagicEntry, rules: Ruleset): string {
  if (rules.magicSystem(e.system)?.by !== 'rarity') return e.circle ? String(e.circle) : '';
  const rs: string[] = e.rarity ? [e.rarity] : (e.rarities ?? []);
  const letters = rules.magic.rarities.filter((r) => rs.includes(r.id)).map((r) => r.letter ?? r.name.charAt(0));
  return letters.length > 1 ? `${letters[0]}-${letters[letters.length - 1]}` : (letters[0] ?? '');
}

export function magicCardScope(e: MagicEntry, rules: Ruleset): Scope {
  return {
    m: {
      name: e.name,
      type: magicType(e, rules),
      number: magicNumber(e, rules),
      // only where the rules list cantrips for the system
      cantrip: rules.magicSystem(e.system)?.cantrips ? (e.cantrip ?? '') : '',
      text: e.text ?? e.summary ?? '',
      page: e.page ?? ''
    }
  };
}

// The icon for an entry's top-left circle: a module's layout/icons/<key>.svg, the first of its tags (lower case) that
// has one, its system, then a dweomer's form. A tag's icon for one system comes first (divine-divination.svg, Heph's
// divine divination symbol, before divination.svg). '' when none has one.
const icons = import.meta.glob<string>('../../../../modules/*/layout/icons/*.svg', { eager: true, query: '?url', import: 'default' });
// `only`: the tags that may give the symbol (the system's iconTags in rules.json: an arcane spell shows its school,
// never its element); all of them when left out.
export function iconKeys(e: MagicEntry, only?: string[]): string[] {
  const slug = (k: string) => k.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const tags = (e.tags ?? []).filter((t) => !only || only.some((o) => slug(o) === slug(t)));
  return [...tags.flatMap((t) => [`${e.system}-${t}`, t]), e.system, e.form ?? ''].filter(Boolean).map(slug);
}
// `modules`: the layout's modules, its own first; only their icons count (another game's symbols never show up).
// Empty: any module's.
export function magicIcon(e: MagicEntry, files: Record<string, string> = icons, modules: string[] = [], only?: string[]): string {
  for (const k of iconKeys(e, only)) {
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
export function magicIconSvg(e: MagicEntry, modules: string[] = [], files: Record<string, string> = iconSources, only?: string[]): string {
  const src = magicIcon(e, files, modules, only);
  return src
    .replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>|<!--[^]*?-->/g, '')
    .replace(/\b(stroke|fill)\s*:\s*(#000(?:000)?|black)\b/gi, '$1:var(--card-line,#231f20)')
    .trim();
}
