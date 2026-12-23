import { describe, expect, it } from 'vitest';
import { LayoutError, keysIn, linksIn, parseLayout } from './parse';
import { scopeCss } from './css';
import { has, lookup, show, truthy } from './values';
import { LAYOUTS, buildLayout, entrySurfaces, layer, layoutFor, pagesOf, papersOf, inkAndPaper, sizeStyle } from './layouts';
import { sheetScope } from './sheet-scope';
import { layoutRoll } from './roll';
import type { LNode } from './parse';
import { sheetView } from '../render';
import { createSheet } from '../sheet';
import { defaultTalents } from '../character';

describe('layout markup', () => {
  it('reads the whitelist and the Companion elements', () => {
    const nodes = parseLayout(`
      <div class="row" data-print="never"><hexmarch-portrait class="p"></hexmarch-portrait>
        <h2>Hi <hexmarch-value key="flavor.name"></hexmarch-value></h2>
        <hexmarch-each list="me.saves" as="s" max="6"><hexmarch-roll check="save" key="s.id" hexmarch-class="hot:s.low"><hexmarch-value key="s.target" format="signed"></hexmarch-value>+</hexmarch-roll></hexmarch-each>
        <hexmarch-action do="prep" off="me.dead">HP</hexmarch-action>
        <hexmarch-if key="me.magic" not>No magic&nbsp;here</hexmarch-if>
      </div>`);
    expect(nodes).toHaveLength(1);
    const div = nodes[0] as Extract<(typeof nodes)[0], { t: 'el' }>;
    expect(div).toMatchObject({ t: 'el', tag: 'div', cls: 'row', print: 'never' });
    expect(div.children.map((n) => n.t)).toEqual(['portrait', 'text', 'el', 'text', 'each', 'text', 'action', 'text', 'if']);
    expect(div.children[4]).toMatchObject({ t: 'each', list: 'me.saves', as: 's', max: 6 });
    expect(div.children[8]).toMatchObject({ t: 'if', key: 'me.magic', not: true, children: [{ t: 'text', text: 'No magic here' }] });
    expect(keysIn(nodes).map((k) => `${k.key}${k.local ? ' (local)' : ''}`)).toEqual(['flavor.name', 'me.saves', 's.id (local)', 's.low (local)', 's.target (local)', 'me.dead', 'me.magic']);
  });

  it('reads screen panels, widgets and tooltips (the screen sheet is the module layout, Heph 2026-12-09)', () => {
    const nodes = parseLayout(`<hexmarch-panel name="abilities"><h2>Abilities</h2><hexmarch-roll check="save" key="a.save" hexmarch-title="a.hint">x</hexmarch-roll><hexmarch-widget name="effects"></hexmarch-widget></hexmarch-panel>`);
    expect(nodes[0]).toMatchObject({ t: 'panel', name: 'abilities' });
    const panel = nodes[0] as Extract<(typeof nodes)[0], { t: 'panel' }>;
    expect(panel.children.map((n) => n.t)).toEqual(['el', 'roll', 'widget']);
    expect(panel.children[1]).toMatchObject({ title: 'a.hint' });
    expect(panel.children[2]).toMatchObject({ t: 'widget', name: 'effects' });
    expect(keysIn(nodes).map((k) => k.key)).toEqual(['a.save', 'a.hint']);
    for (const b of ['<hexmarch-widget name="console"></hexmarch-widget>', '<hexmarch-panel>x</hexmarch-panel>', '<div hexmarch-title="a b">x</div>']) expect(() => parseLayout(b), b).toThrow(LayoutError);
  });

  it('reads deep links and the spots they land on, and checks that each lands somewhere (Heph 2026-12-09)', () => {
    const nodes = parseLayout(`<hexmarch-go to="inventory.hands" quick="main" key="s.id" off="me.x">Main</hexmarch-go><hexmarch-panel name="inventory"><h2>Gear</h2><hexmarch-anchor name="hands"></hexmarch-anchor></hexmarch-panel>`);
    expect(nodes[0]).toMatchObject({ t: 'go', to: 'inventory.hands', quick: 'main', key: 's.id', off: 'me.x' });
    expect(linksIn(nodes)).toEqual({ links: [{ to: 'inventory.hands', quick: 'main' }], targets: ['inventory', 'inventory.hands'] });
    expect(keysIn(nodes).map((k) => k.key)).toEqual(['s.id', 'me.x']);
    const lay = buildLayout('x', { 'screen.html': '<hexmarch-panel name="status"><h2>S</h2></hexmarch-panel>', 'card-front.html': '<hexmarch-go to="statsu" quick="hp">HP</hexmarch-go>' });
    expect(lay.problems).toEqual(['card-front.html: to="statsu" isn\'t a panel or spot of screen.html', 'card-front.html: quick="hp" needs layout/quick-hp.html']);
    for (const b of ['<hexmarch-go to="a.b.c">x</hexmarch-go>', '<hexmarch-go to="inventory" quick="Hand_Picker">x</hexmarch-go>', '<hexmarch-anchor></hexmarch-anchor>']) expect(() => parseLayout(b), b).toThrow(LayoutError);
  });

  it('reads the edit pieces a ruleset builds its own editors from (Heph 2026-12-12)', () => {
    const [field] = parseLayout(`<hexmarch-field key="me.hp" label="Current HP" focus>`);
    expect(field).toMatchObject({ t: 'field', key: 'me.hp', label: 'Current HP', focus: true });
    const kinds = ['-5', 'me.level', '-me.con', '-1d6', '1d6+{me.con}'].map((by) => (parseLayout(`<hexmarch-do verb="add" key="me.hp" by="${by}">x</hexmarch-do>`)[0] as { kind: string }).kind);
    expect(kinds).toEqual(['number', 'value', 'value', 'dice', 'dice']);
    expect(parseLayout(`<hexmarch-do verb="set" key="me.hp" to="me.hpMax">x</hexmarch-do>`)[0]).toMatchObject({ t: 'edit', op: 'set', to: 'me.hpMax' });
    expect(parseLayout(`<hexmarch-do verb="close">Done</hexmarch-do>`)[0]).toMatchObject({ t: 'close' });
    expect(parseLayout(`<hexmarch-do verb="pick" slot="off" off="me.mainHeavy">x</hexmarch-do>`)[0]).toMatchObject({ t: 'pick', slot: 'off', off: 'me.mainHeavy' });
    expect(() => parseLayout(`<hexmarch-do verb="pick">x</hexmarch-do>`)).toThrow(/slot=/);
    for (const by of ['0', '', 'd6 d6', '1d6+{nope nope}']) expect(() => parseLayout(`<hexmarch-do verb="add" key="me.hp" by="${by}">x</hexmarch-do>`)).toThrow(/by=/);
    expect(() => parseLayout(`<hexmarch-do verb="set" key="me.hp" to="max hp">x</hexmarch-do>`)).toThrow(/to=/);
  });

  it('reads buttons as verbs: roll and prepare, the long forms of hexmarch-roll and hexmarch-action (Heph 2026-12-09)', () => {
    expect(parseLayout(`<hexmarch-do verb="roll" check="save" key="s.id">x</hexmarch-do>`)).toEqual(parseLayout(`<hexmarch-roll check="save" key="s.id">x</hexmarch-roll>`));
    expect(parseLayout(`<hexmarch-do verb="prepare" key="p.circle">x</hexmarch-do>`)).toEqual(parseLayout(`<hexmarch-action do="prep" key="p.circle">x</hexmarch-action>`));
    expect(() => parseLayout(`<hexmarch-do verb="dance">x</hexmarch-do>`)).toThrow(/verb is one of roll, prepare/);
  });

  it('refuses anything that could run or reach out', () => {
    const bad = [
      '<script>alert(1)</script>',
      '<div onclick="x()">x</div>',
      '<a href="https://x">x</a>',
      '<img src="x">',
      '<div style="color:red">x</div>',
      '<iframe></iframe>',
      '<hexmarch-roll check="e val()" key="me.x">x</hexmarch-roll>',
      '<hexmarch-value key="constructor[0]"></hexmarch-value>',
      '<hexmarch-action do="delete">x</hexmarch-action>',
      '<div>unclosed',
      '<div></span>'
    ];
    for (const b of bad) expect(() => parseLayout(b), b).toThrow(LayoutError);
  });
});

describe('layout css', () => {
  it('scopes rules and keeps @media print', () => {
    expect(scopeCss('.a .b > li, b.x:disabled { color: red; font: 700 2cqw/1 Georgia, serif }\n@media print { .a { display: none } }', '.lay-x')).toBe(
      '.lay-x .a .b > li, .lay-x b.x:disabled { color: red; font: 700 2cqw/1 Georgia, serif }\n@media print { .lay-x .a { display: none } }'
    );
  });

  it('allows custom properties, e.g. a card colour per system', () => {
    expect(scopeCss('.sys-arcane { --card-line: #1d3a6e }', '.s')).toBe('.s .sys-arcane { --card-line: #1d3a6e }');
  });

  it('refuses what could load or escape', () => {
    for (const bad of [
      '.a { background: url(https://x) }',
      '@import "x.css";',
      '.a { position: fixed }',
      '#id { color: red }',
      'body { color: red }',
      '.a::before { content: "x" }',
      '.a { font-family: Comic Sans }',
      '@font-face { font-family: x }'
    ]) expect(() => scopeCss(bad, '.s'), bad).toThrow(LayoutError);
  });
});

describe('named values', () => {
  it('reads dotted names from plain data only', () => {
    const scope = { me: { a: [1], n: 0, o: { b: 'x' } } };
    expect(lookup(scope, 'me.o.b')).toBe('x');
    expect(lookup(scope, 'me.o.toString')).toBeUndefined();
    expect(has(scope, 'me.n')).toBe(true);
    expect([truthy([]), truthy(0), truthy('x'), truthy([1])]).toEqual([false, false, true, true]);
    expect([show(2, 'signed'), show(-1, 'signed'), show({}), show(null)]).toEqual(['+2', '-1', '', '']);
  });
});

describe('the E9 layout', () => {
  const abilities = { con: 0, str: -1, dex: 0, int: 2, wis: 1, cha: 0 };
  const sheets = [
    createSheet({ name: 'Maeve', origin: 'human', classId: 'wizard', abilities, talentBase: defaultTalents(abilities) }),
    createSheet({ name: 'Holly', origin: 'human', classId: 'expert', abilities, talentBase: defaultTalents(abilities), firstTraining: 'stealth' }),
    createSheet({ rules: 'e9', name: 'Ash', origin: 'human', classId: 'fighter', abilities, talentBase: defaultTalents(abilities) })
  ];

  it('loads cleanly, with every surface but the magic card and its back (each game draws its own: mm-core has them)', () => {
    const e9 = LAYOUTS['e9-core'];
    expect(e9.problems).toEqual([]);
    expect(layoutFor('mm')?.problems).toEqual([]);
    expect(Object.keys(e9.surfaces).sort()).toEqual(['card-back', 'card-front', 'creature-back', 'page-1', 'page-2', 'page-3', 'page-4', 'paper-1', 'paper-2', 'quick-armor', 'quick-features', 'quick-hp', 'quick-main', 'quick-off', 'quick-prep', 'quick-worn', 'quick-xp', 'screen']);
    expect(pagesOf(e9)).toEqual(['page-1', 'page-2', 'page-3', 'page-4']);
    expect(e9.sizes['card-front']).toEqual({ width: 5, height: 3 });
    expect(e9.cards).toEqual({});
    expect(e9.css).toContain('.lay-e9-core .face .name');
    expect(layoutFor('e9')?.module).toBe('e9-core');
    expect(layoutFor('mm')?.modules).toEqual(['mm-core', 'e9-core']);
  });

  it('uses only values the sheet and the engine provide', () => {
    for (const s of sheets) {
      for (const edit of [true, false]) {
        const scope = sheetScope(sheetView(s), { live: edit, edit });
        for (const [surface, nodes] of Object.entries(LAYOUTS['e9-core'].surfaces)) {
          if ([...entrySurfaces(layoutFor('mm')!), 'creature-back'].includes(surface)) continue;  // a card's scope is its entry (card-scope.test.ts, creature-scope.test.ts)
          for (const k of keysIn(nodes!)) if (!k.local) expect(has(scope, k.key), `${s.name}: ${k.key}`).toBe(true);
        }
      }
    }
  });

  it('prints its pages on the art, which holds no scripts, links or embedded files', () => {
    const e9 = LAYOUTS['e9-core'];
    expect(Object.keys(e9.art).sort()).toEqual(['page-1', 'page-2', 'paper-1', 'paper-2']);
    const files = import.meta.glob<string>(['../../../../modules/*/layout/*.svg', '../../../../modules/*/layout/icons/*.svg'], { eager: true, query: '?raw', import: 'default' });
    expect(Object.keys(files).length).toBeGreaterThan(0);
    for (const [name, svg] of Object.entries(files)) {
      expect(svg, name).not.toMatch(/<script|<foreignObject|<image|\bon[a-z]+\s*=|href\s*=\s*["'](?!#)/i);
      expect(svg, `${name}: text should be converted to curves`).not.toMatch(/<text/);
    }
  });

  it('rolls every roll button on the paper editor (each key names something the rules can roll)', () => {
    const v = sheetView(createSheet({ name: 'Maeve', origin: 'human', classId: 'wizard', abilities, talentBase: defaultTalents(abilities) }));
    const scope = sheetScope(v, { live: true, edit: false });
    const rolls = (nodes: LNode[]): Extract<LNode, { t: 'roll' }>[] =>
      nodes.flatMap((n) => [...(n.t === 'roll' ? [n] : []), ...('children' in n ? rolls(n.children) : [])]);
    const all = papersOf(LAYOUTS['e9-core']).flatMap((p) => rolls(LAYOUTS['e9-core'].surfaces[p]!));
    expect(all.filter((r) => r.check === 'save')).toHaveLength(6);
    for (const r of all) expect(layoutRoll(v, r.check, lookup(scope, r.key), { label: r.label, min: r.min }), `${r.check} ${r.key}`).toBeTruthy();
  });

  it('draws the paper editor on the printed pages\' art, in the app\'s colours', () => {
    const e9 = LAYOUTS['e9-core'];
    expect(papersOf(e9)).toEqual(['paper-1', 'paper-2']);
    expect(e9.artSvg['paper-1']).toBe(e9.artSvg['page-1']);
    expect(e9.sizes['paper-2']).toEqual({ width: 8.5, height: 11 });
    expect(e9.artSvg['paper-1']).toContain('var(--art-paper,#fff)');
    expect(e9.artSvg['paper-1']).toContain('var(--art-ink,#000)');
    expect(inkAndPaper('<path style="fill:#fff;stroke:#282828"/><path style="fill:#9b9b9b"/>')).toBe('<path style="fill:var(--art-paper,#fff);stroke:var(--art-ink,#282828)"/><path style="fill:#9b9b9b"/>');
    expect(buildLayout('x', {}, '', {}, {}, { art: { 'paper-1': 'page-1' } }).problems[0]).toMatch(/borrows art from "page-1"/);
  });

  it('carries a full form onto the next page', () => {
    const many = createSheet({ name: 'Pack', origin: 'human', classId: 'expert', abilities, talentBase: defaultTalents(abilities) });
    many.inventory.items.push(...Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, name: `Thing ${i}`, qty: 1 })));
    const scope = sheetScope(sheetView(many), { live: false, edit: false });
    const nodes = parseLayout('<hexmarch-if key="me.items" over="17"><hexmarch-each list="me.items" as="i" from="17"><b><hexmarch-value key="i.label"></hexmarch-value></b></hexmarch-each></hexmarch-if>');
    expect(nodes[0]).toMatchObject({ t: 'if', over: 17, children: [{ t: 'each', from: 17 }] });
    expect((scope.me as { items: unknown[] }).items.length).toBeGreaterThan(17);
  });

  it('reports a broken layout instead of failing', () => {
    const l = buildLayout('x', { 'card-front.html': '<script></script>', 'Cover Page.html': '' }, '.a { background: url(x) }');
    expect(l.problems).toHaveLength(3);
    expect(l.surfaces['card-front']).toBeUndefined();
  });
});

describe('layered layouts', () => {
  it("lays a module's own surfaces, art and styles over its base's (Heph: each game brings its own art)", () => {
    const e9 = LAYOUTS['e9-core'];
    const mm = buildLayout('mm-core', { 'card-magic.html': '<div class="x"></div>' }, '.x { color: red }', { 'card-magic': '/mm.svg' });
    const l = layer(e9, mm);
    expect(l.modules).toEqual(['mm-core', 'e9-core']);
    expect(l.scope).toBe('lay-e9-core lay-mm-core');
    expect(l.surfaces['card-front']).toBe(e9.surfaces['card-front']);
    expect(l.surfaces['card-magic']).toBe(mm.surfaces['card-magic']);
    expect(l.art['card-magic']).toBe('/mm.svg');
    expect(l.css.indexOf('.lay-mm-core .x')).toBeGreaterThan(l.css.indexOf('.lay-e9-core'));
  });

  it('gives each ruleset its own module, layered only over the module it extends', () => {
    expect(layoutFor('e9')?.module).toBe('e9-core');
    // mm-core extends e9-core: its layout (when it has one) sits on top, otherwise e9-core's is used as is.
    const mm = layoutFor('mm')!;
    expect(mm.surfaces['card-front']).toBe(LAYOUTS['e9-core'].surfaces['card-front']);
    expect(mm.modules.at(-1)).toBe('e9-core');
  });

  it("takes card sizes and entry cards from the module's layout.json (Heph 2026-12-08: the card layout is the module's)", () => {
    const mm = layoutFor('mm')!;
    expect(mm.cards.magic).toEqual({ front: 'card-magic', back: 'card-magic-back' });
    expect(mm.sizes['card-magic']).toEqual({ width: 3, height: 5 });
    expect(mm.sizes['card-front']).toEqual({ width: 5, height: 3 });
    expect(sizeStyle(mm, 'card-magic')).toContain('--sheet-w:3in');
    const tarot = buildLayout('tarot', { 'card-tarot.html': '<div></div>' }, '', {}, {}, { sizes: { 'card-tarot': { width: 2.75, height: 4.75 } }, cards: { magic: { front: 'card-tarot' } } });
    expect(tarot.problems).toEqual([]);
    expect(tarot.cards.magic.back).toBeUndefined();
    expect(buildLayout('bad', {}, '', {}, {}, { sizes: { x: { width: 0, height: 2 } } }).problems.length).toBe(1);
  });
});

// Heph 2026-12-11: slots are the rules' (hands, armor, worn items); a layout's pickers name them by id.
describe('slot pickers (hexmarch-slot)', () => {
  it('parses with or without a name', () => {
    expect(parseLayout('<hexmarch-slot name="ringL"></hexmarch-slot><hexmarch-slot></hexmarch-slot>').map((n) => n.t === 'slot' && n.name)).toEqual(['ringL', undefined]);
  });
  it('every slot e9-core\'s layouts name is one of e9-core\'s rules slots', async () => {
    const { rulesFor } = await import('../../rules/rules');
    const ids = new Set(rulesFor('e9').slots.map((s) => s.id));
    const walk = (nodes: ReturnType<typeof parseLayout>): string[] => nodes.flatMap((n) => [...(n.t === 'slot' && n.name ? [n.name] : []), ...('children' in n ? walk(n.children) : [])]);
    const named = Object.values(LAYOUTS['e9-core'].surfaces).flatMap((nodes) => walk(nodes ?? []));
    expect(named.length).toBeGreaterThan(0);
    for (const id of named) expect(ids.has(id), id).toBe(true);
  });
});
