import { describe, expect, it } from 'vitest';

// Heph 2026-12-08: "*nothing* should be hardcoded on your end. You should render based on whatever the rules json
// tells you to render." This guard collects the rules words of every rules module (ability, save, skill, class,
// origin, attitude, magic system and damage type names) and looks for them in the app's string literals, outside
// comments and tests. KNOWN lists what is still left to move, file by file: a word may come off the list, never go on.
// Some are the same word meaning something else (the dice "Hold" button, the "Lore" foldout).
const KNOWN: Record<string, string[]> = {
  'bestiary/bestiary.ts': ['Blast', 'Curse', 'Death', 'Fear', 'Hold', 'Trick'],
  'bestiary/creature.ts': ['fey beast'],
  'components/Creatures.svelte': ['Hold'],
  'components/DicePanel.svelte': ['Hold'],
  'components/EnchantmentField.svelte': ['Arcane', 'Dweomer'],
  'components/Followers.svelte': ['Hold'],
  'components/GearEditor.svelte': ['Dweomer'],
  'components/HoldMenu.svelte': ['Hold'],
  'components/Lore.svelte': ['Lore'],
  'components/Render.svelte': ['Glamour', 'Miracle', 'Spell'],
  'components/Rules.svelte': ['Lore'],
  'components/XpPanel.svelte': ['Expert', 'Fighter'],
  'components/layout/LayoutNodes.svelte': ['Hold'],
  'equipment/equipment.ts': ['Arcane', 'Divine', 'Dweomer', 'Materia Mundi', 'Primal', 'physical'],
  'lib/magic-effects.ts': ['physical'],
  'lib/sheet.ts': ['Dweomer', 'Expert', 'Friendly', 'Materia Mundi'],
  'lib/wiki.ts': ['Arcane'],
  'rules/lore.ts': ['Lore'],
  'rules/rules.ts': ['Expert', 'Fighter', 'Lore']
};

interface RulesFile {
  attributes?: { label: string; items: { label: string; short?: string }[] }[];
  classes?: { name: string; resources?: { lists?: { label: string }[]; pools?: { label: string }[] } }[];
  ranks?: Record<string, { names?: string[] } | string>;
  events?: Record<string, string>;
  origins?: { name: string }[];
  attitudes?: { table: { name: string }[] };
  magic?: { systems?: { name?: string; noun?: string; heading?: string }[] };
  damage?: { types?: string[] };
  modifiers?: { spectrum?: { label: string }[]; picks?: { label: string }[] };
  brand?: string;
}
const rules = import.meta.glob<RulesFile>('../../../modules/*/rules.json', { eager: true, import: 'default' });
const sources = import.meta.glob<string>(['../**/*.ts', '../**/*.svelte', '!../**/*.test.ts'], { eager: true, query: '?raw', import: 'default' });

function rulesWords(): Set<string> {
  const w = new Set<string>(['Materia Mundi', 'fey beast', 'fair folk']);
  for (const r of Object.values(rules)) {
    for (const g of r.attributes ?? []) for (const a of g.items ?? []) w.add(a.label);
    for (const x of [...(r.classes ?? []), ...(r.origins ?? []), ...(r.attitudes?.table ?? [])]) w.add(x.name);
    for (const s of r.magic?.systems ?? []) for (const x of [s.name, s.noun, s.heading]) if (x) w.add(x);
    for (const t of r.damage?.types ?? []) w.add(t);
    // Resources: what a class's lists and pools are called, rank names, refresh buttons ("_" keys are notes).
    for (const c of r.classes ?? []) for (const x of [...(c.resources?.lists ?? []), ...(c.resources?.pools ?? [])]) w.add(x.label);
    for (const [k, rank] of Object.entries(r.ranks ?? {})) if (!k.startsWith('_') && typeof rank === 'object') for (const n of rank.names ?? []) w.add(n);
    for (const [k, e] of Object.entries(r.events ?? {})) if (!k.startsWith('_')) w.add(e);
    // Roll modifiers, all but the spectrum's plain middle (a word like "Normal" means too much else).
    const steps = r.modifiers?.spectrum ?? [];
    for (const x of [...steps.filter((_, i) => i !== Math.floor((steps.length - 1) / 2)), ...(r.modifiers?.picks ?? [])]) w.add(x.label);
    if (r.brand) w.add(r.brand);
  }
  return w;
}

const code = (src: string) => src.replace(/\/\*[^]*?\*\//g, '').replace(/<!--[^]*?-->/g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('no rules hard-coded in the app', () => {
  it('finds no new rules words in string literals', () => {
    const words = [...rulesWords()];
    expect(words).toContain('Constitution');
    expect(words).toContain('Spellbook');
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const found: Record<string, string[]> = {};
    for (const [path, src] of Object.entries(sources)) {
      const file = path.startsWith('./') ? `rules/${path.slice(2)}` : path.replace(/^\.\.\//, '');
      const strings = [...code(src).matchAll(/['"`]([^'"`\n]*)['"`]/g)].map((m) => m[1]);
      const hit = words.filter((w) => strings.some((s) => new RegExp(`\\b${esc(w)}\\b`, 'i').test(s))).sort();
      const extra = hit.filter((w) => !(KNOWN[file] ?? []).includes(w));
      if (extra.length) found[file] = extra;
    }
    expect(found).toEqual({});
  });
});
