// The sheet layouts the app is built with: each module folder's layout/ (SHEET_LAYOUT.md section 2),
// read and checked once. Each game brings its own art (Heph 2026-12-08). A ruleset uses its own module's layout; a
// module that "extends" another (mm-core extends e9-core) is LAYERED over that one's: a surface, art or icon of its
// own wins, the base fills in the rest. A root with no layout of its own still falls back to e9-core's for now.
import { CORE_RULES } from '../../rules/core-modules';
import { scopeCss } from './css';
import { LayoutError, linksIn, parseLayout, type LNode } from './parse';

// A surface is any layout file a module names (card-front.html, card-magic.html, page-2.html): the module says what
// each is for in layout/layout.json (Heph 2026-12-08: the card layout is the module's). The Companion knows the roles:
// card-front and card-back are a character's (and a creature's) card, creature-back a creature card's back, page-N the
// letter pages in order, and layout.json "cards" names the surfaces that print one entry each (its "magic" card).
export const SURFACE_NAME = /^[a-z][a-z0-9-]*$/;
export type Surface = string;
// The letter pages of a layout, in order; a page after the first prints only when its layout shows something.
export const pagesOf = (lay: Layout | undefined): string[] => numbered(lay, 'page');
// The paper editor's pages (paper-N, Heph 2026-12-12): the full editor drawn on the record sheet's art, live.
export const papersOf = (lay: Layout | undefined): string[] => numbered(lay, 'paper');
const numbered = (lay: Layout | undefined, kind: string): string[] =>
  Object.keys(lay?.surfaces ?? {}).filter((s) => new RegExp(`^${kind}-\\d+$`).test(s)).sort((a, b) => Number(a.slice(kind.length + 1)) - Number(b.slice(kind.length + 1)));

// A printed surface's size in inches (layout.json "sizes").
export interface Size { width: number; height: number }
// An entry card: the surface its front is drawn on and, when it has one, its back.
export interface EntryCard { front: string; back?: string }
// layout/layout.json: the surfaces' printed sizes, the entry cards, and art one surface borrows from another
// ("art": {"paper-1": "page-1"}: the paper editor's page 1 is drawn on page 1's art).
export interface LayoutInfo { sizes?: Record<string, Size>; cards?: Record<string, EntryCard>; art?: Record<string, string> }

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
  // An entry card's or a page's art as SVG source, drawn inline so layout.css can colour it (--card-ornament,
  // --card-line; a page's whites and blacks become --art-paper and --art-ink, see inkAndPaper).
  artSvg: Partial<Record<Surface, string>>;
  sizes: Record<string, Size>;
  cards: Record<string, EntryCard>;
  problems: string[];
}

// The surfaces that print one entry each, fronts and backs.
export const entrySurfaces = (lay: Layout): string[] => Object.values(lay.cards).flatMap((c) => [c.front, ...(c.back ? [c.back] : [])]);

// A surface's size as CSS: --sheet-w and --sheet-h in inches, --sheet-ar its aspect ratio; and the @page rule printing
// it one per page. Undefined when the layout gives no size.
export function sizeStyle(lay: Layout | undefined, surface: string): string | undefined {
  const z = lay?.sizes[surface];
  return z ? `--sheet-w:${z.width}in;--sheet-h:${z.height}in;--sheet-ar:${z.width} / ${z.height}` : undefined;
}
export function pageRule(lay: Layout | undefined, surface: string, margin = '0'): string {
  const z = lay?.sizes[surface];
  return z ? `@page { size: ${z.width}in ${z.height}in; margin: ${margin}; }` : '';
}
// "5×3": a surface's size for labels.
export function sizeLabel(lay: Layout | undefined, surface: string): string {
  const z = lay?.sizes[surface];
  return z ? `${z.width}×${z.height}` : '';
}

const html = import.meta.glob<string>('../../../../modules/*/layout/*.html', { eager: true, query: '?raw', import: 'default' });
const artFiles = import.meta.glob<string>(['../../../../modules/*/layout/page-*.svg', '../../../../modules/*/layout/card-*.svg'], { eager: true, query: '?url', import: 'default' });
const cardSvgs = import.meta.glob<string>(['../../../../modules/*/layout/card-*.svg', '../../../../modules/*/layout/page-*.svg'], { eager: true, query: '?raw', import: 'default' });

// A page's art drawn in the app's colours (Heph 2026-12-12: the paper editor matches the app): white becomes
// --art-paper and black or near-black becomes --art-ink, each falling back to the printed colour. Greys stay.
export function inkAndPaper(svg: string): string {
  return svg.replace(/(fill|stroke)\s*:\s*(#[0-9a-f]{3}\b|#[0-9a-f]{6}\b|white|black)/gi, (m, prop: string, col: string) => {
    const c = col.toLowerCase();
    const hex = c === 'white' ? 'ffffff' : c === 'black' ? '000000' : c.length === 4 ? [...c.slice(1)].map((x) => x + x).join('') : c.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (light > 0.97) return `${prop}:var(--art-paper,${col})`;
    if (light < 0.2) return `${prop}:var(--art-ink,${col})`;
    return m;
  });
}
const styles = import.meta.glob<string>('../../../../modules/*/layout/layout.css', { eager: true, query: '?raw', import: 'default' });
const infos = import.meta.glob<LayoutInfo>('../../../../modules/*/layout/layout.json', { eager: true, import: 'default' });

export function buildLayout(module: string, files: Record<string, string>, css = '', art: Layout['art'] = {}, artSvg: Layout['artSvg'] = {}, info: LayoutInfo = {}): Layout {
  const scope = `lay-${module}`;
  const problems: string[] = [];
  const surfaces: Layout['surfaces'] = {};
  for (const [name, src] of Object.entries(files)) {
    const surface = name.replace(/\.html$/, '') as Surface;
    if (!SURFACE_NAME.test(surface)) {
      problems.push(`${name}: a surface's name is lowercase letters, digits and hyphens`);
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
  const sizes: Record<string, Size> = {};
  for (const [k, z] of Object.entries(info.sizes ?? {})) {
    if (z && typeof z.width === 'number' && typeof z.height === 'number' && z.width > 0 && z.height > 0) sizes[k] = { width: z.width, height: z.height };
    else problems.push(`layout.json: the size of "${k}" needs a width and height in inches`);
  }
  const cards: Record<string, EntryCard> = {};
  for (const [k, c] of Object.entries(info.cards ?? {})) {
    if (c && typeof c.front === 'string') cards[k] = { front: c.front, ...(typeof c.back === 'string' ? { back: c.back } : {}) };
    else problems.push(`layout.json: the "${k}" card needs a front`);
  }
  // Art one surface borrows from another (the paper editor's pages draw on the printed pages' art), and its size.
  for (const [k, from] of Object.entries(info.art ?? {})) {
    if (typeof from !== 'string' || !(art[from] || artSvg[from])) {
      problems.push(`layout.json: "${k}" borrows art from "${from}", which has none`);
      continue;
    }
    if (art[from]) art[k] = art[from];
    if (artSvg[from]) artSvg[k] = artSvg[from];
    if (!sizes[k] && sizes[from]) sizes[k] = sizes[from];
  }
  const out: Layout = { module, modules: [module], scope, surfaces, css: scoped, art, artSvg, sizes, cards, problems };
  // A module with its own screen layout must link only to panels it has; one without may be layered over a base's.
  if (surfaces.screen) problems.push(...linkProblems(out));
  return out;
}

// Deep links that land nowhere: a hexmarch-go whose panel or spot the screen layout lacks, or whose quick popup
// (layout/quick-<name>.html) is missing.
export function linkProblems(lay: Layout): string[] {
  const targets = new Set(linksIn(lay.surfaces.screen ?? []).targets);
  const out: string[] = [];
  for (const [surface, nodes] of Object.entries(lay.surfaces)) {
    for (const l of linksIn(nodes ?? []).links) {
      if (!targets.has(l.to)) out.push(`${surface}.html: to="${l.to}" isn't a panel or spot of screen.html`);
      if (l.quick && !lay.surfaces[`quick-${l.quick}`]) out.push(`${surface}.html: quick="${l.quick}" needs layout/quick-${l.quick}.html`);
    }
  }
  return [...new Set(out)];
}

function fromFiles(): Record<string, Layout> {
  const byModule: Record<string, Record<string, string>> = {};
  for (const [path, src] of Object.entries(html)) {
    const m = /modules\/([^/]+)\/layout\/([^/]+)$/.exec(path);
    if (m) (byModule[m[1]] ??= {})[m[2]] = src;
  }
  // A module may bring only a stylesheet or art (to colour or redraw e9-core's surfaces).
  for (const path of [...Object.keys(styles), ...Object.keys(artFiles), ...Object.keys(infos)]) {
    const m = /modules\/([^/]+)\/layout\//.exec(path);
    if (m) byModule[m[1]] ??= {};
  }
  const out: Record<string, Layout> = {};
  for (const [module, files] of Object.entries(byModule)) {
    const css = Object.entries(styles).find(([p]) => p.includes(`/modules/${module}/layout/`))?.[1] ?? '';
    const art: Layout['art'] = {};
    for (const [p, url] of Object.entries(artFiles)) {
      const m = new RegExp(`/modules/${module}/layout/(page-\\d+|card-[a-z0-9-]+)\\.svg$`).exec(p);
      if (m) art[m[1]] = url;
    }
    const artSvg: Layout['artSvg'] = {};
    for (const [p, src] of Object.entries(cardSvgs)) {
      const m = new RegExp(`/modules/${module}/layout/(card-[a-z0-9-]+|page-\\d+)\\.svg$`).exec(p);
      if (!m) continue;
      const svg = src.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>|<!--[^]*?-->/g, '').trim();
      artSvg[m[1]] = m[1].startsWith('page-') ? inkAndPaper(svg) : svg;
    }
    const info = Object.entries(infos).find(([p]) => p.includes(`/modules/${module}/layout/`))?.[1] ?? {};
    out[module] = buildLayout(module, files, css, art, artSvg, info);
    for (const p of out[module].problems) console.warn(`Layout ${module}: ${p}`);
  }
  return out;
}

export const LAYOUTS: Record<string, Layout> = fromFiles();

// One module's layout over another's: both scopes go on each surface, so both stylesheets apply (the top one last).
export function layer(base: Layout, top: Layout): Layout {
  const out: Layout = {
    module: top.module,
    modules: [...top.modules, ...base.modules],
    scope: `${base.scope} ${top.scope}`,
    surfaces: { ...base.surfaces, ...top.surfaces },
    css: [base.css, top.css].filter(Boolean).join('\n'),
    art: { ...base.art, ...top.art },
    artSvg: { ...base.artSvg, ...top.artSvg },
    sizes: { ...base.sizes, ...top.sizes },
    cards: { ...base.cards, ...top.cards },
    problems: [...base.problems, ...top.problems]
  };
  out.problems = [...new Set([...out.problems, ...linkProblems(out)])];
  return out;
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
