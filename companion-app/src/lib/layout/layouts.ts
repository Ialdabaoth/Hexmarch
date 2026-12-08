// The sheet layouts the app is built with: each module folder's layout/ (SHEET_LAYOUT.md section 2),
// read and checked once. Each game brings its own art (Heph 2026-12-08). A ruleset uses its own module's layout; a
// module that "extends" another (mm-core extends e9-core) is LAYERED over that one's: a surface, art or icon of its
// own wins, the base fills in the rest. A root with no layout of its own still falls back to e9-core's for now.
import { CORE_RULES } from '../../rules/core-modules';
import { scopeCss } from './css';
import { LayoutError, parseLayout, type LNode } from './parse';

export const SURFACES = ['card-front', 'card-back', 'page-1', 'page-2', 'page-3', 'card-magic', 'card-magic-back', 'creature-back'] as const;
// Index cards for one entry each (3 x 5 in, Heph 2026-12-08): card-magic is a spell, miracle, glamour or dweomer, and
// card-magic-back, when the layout has one, its back.
export const ENTRY_CARDS = ['card-magic', 'card-magic-back'] as const;
// The letter pages, printed in order; a page after the first prints only when its layout shows something.
export const PAGES = ['page-1', 'page-2', 'page-3'] as const;
export type Surface = (typeof SURFACES)[number];

export interface Layout {
  module: string;
  // The modules this layout draws on, its own first (a layered layout: own, then e9-core). Icons are looked up in order.
  modules: string[];
  // The class every surface of this layout carries; layout.css is scoped under it.
  scope: string;
  surfaces: Partial<Record<Surface, LNode[]>>;
  css: string;
  // A page's printed art (layout/page-N.svg, drawn for US letter): the page shows it full size and the
  // layout's values sit on top. Shown as a picture, so nothing in it can run; tests check it anyway.
  art: Partial<Record<Surface, string>>;
  // An entry card's art as SVG source, drawn inline so layout.css can colour it (--card-ornament, --card-line).
  artSvg: Partial<Record<Surface, string>>;
  problems: string[];
}

const html = import.meta.glob<string>('../../../../modules/*/layout/*.html', { eager: true, query: '?raw', import: 'default' });
const artFiles = import.meta.glob<string>(['../../../../modules/*/layout/page-*.svg', '../../../../modules/*/layout/card-*.svg'], { eager: true, query: '?url', import: 'default' });
const cardSvgs = import.meta.glob<string>('../../../../modules/*/layout/card-*.svg', { eager: true, query: '?raw', import: 'default' });
const styles = import.meta.glob<string>('../../../../modules/*/layout/layout.css', { eager: true, query: '?raw', import: 'default' });

export function buildLayout(module: string, files: Record<string, string>, css = '', art: Layout['art'] = {}, artSvg: Layout['artSvg'] = {}): Layout {
  const scope = `lay-${module}`;
  const problems: string[] = [];
  const surfaces: Layout['surfaces'] = {};
  for (const [name, src] of Object.entries(files)) {
    const surface = name.replace(/\.html$/, '') as Surface;
    if (!(SURFACES as readonly string[]).includes(surface)) {
      problems.push(`${name}: not a surface (${SURFACES.join(', ')})`);
      continue;
    }
    try {
      surfaces[surface] = parseLayout(src);
    } catch (e) {
      if (!(e instanceof LayoutError)) throw e;
      problems.push(`${name}: ${e.message}`);
    }
  }
  let scoped = '';
  try {
    scoped = css ? scopeCss(css, `.${scope}`) : '';
  } catch (e) {
    if (!(e instanceof LayoutError)) throw e;
    problems.push(e.message);
  }
  return { module, modules: [module], scope, surfaces, css: scoped, art, artSvg, problems };
}

function fromFiles(): Record<string, Layout> {
  const byModule: Record<string, Record<string, string>> = {};
  for (const [path, src] of Object.entries(html)) {
    const m = /modules\/([^/]+)\/layout\/([^/]+)$/.exec(path);
    if (m) (byModule[m[1]] ??= {})[m[2]] = src;
  }
  // A module may bring only a stylesheet or art (to colour or redraw e9-core's surfaces).
  for (const path of [...Object.keys(styles), ...Object.keys(artFiles)]) {
    const m = /modules\/([^/]+)\/layout\//.exec(path);
    if (m) byModule[m[1]] ??= {};
  }
  const out: Record<string, Layout> = {};
  for (const [module, files] of Object.entries(byModule)) {
    const css = Object.entries(styles).find(([p]) => p.includes(`/modules/${module}/layout/`))?.[1] ?? '';
    const art: Layout['art'] = {};
    for (const [p, url] of Object.entries(artFiles)) {
      const m = new RegExp(`/modules/${module}/layout/(page-\\d|card-[a-z-]+)\\.svg$`).exec(p);
      if (m && ([...PAGES, ...ENTRY_CARDS] as readonly string[]).includes(m[1])) art[m[1] as Surface] = url;
    }
    const artSvg: Layout['artSvg'] = {};
    for (const [p, src] of Object.entries(cardSvgs)) {
      const m = new RegExp(`/modules/${module}/layout/(card-[a-z-]+)\\.svg$`).exec(p);
      if (m && (ENTRY_CARDS as readonly string[]).includes(m[1])) artSvg[m[1] as Surface] = src.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>|<!--[^]*?-->/g, '').trim();
    }
    out[module] = buildLayout(module, files, css, art, artSvg);
    for (const p of out[module].problems) console.warn(`Layout ${module}: ${p}`);
  }
  return out;
}

export const LAYOUTS: Record<string, Layout> = fromFiles();

// One module's layout over another's: both scopes go on each surface, so both stylesheets apply (the top one last).
export function layer(base: Layout, top: Layout): Layout {
  return {
    module: top.module,
    modules: [...top.modules, ...base.modules],
    scope: `${base.scope} ${top.scope}`,
    surfaces: { ...base.surfaces, ...top.surfaces },
    css: [base.css, top.css].filter(Boolean).join('\n'),
    art: { ...base.art, ...top.art },
    artSvg: { ...base.artSvg, ...top.artSvg },
    problems: [...base.problems, ...top.problems]
  };
}

const layered = new Map<string, Layout>();
export function layoutFor(ruleset: string): Layout | undefined {
  const rules = CORE_RULES[ruleset];
  const own = rules?.module ? LAYOUTS[rules.module] : undefined;
  const base = rules?.extends ? LAYOUTS[rules.extends] : undefined;
  if (own && base) {
    if (!layered.has(own.module)) layered.set(own.module, layer(base, own));
    return layered.get(own.module);
  }
  return own ?? base ?? LAYOUTS['e9-core'];
}
