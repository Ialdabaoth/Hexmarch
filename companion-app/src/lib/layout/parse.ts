// Sheet layouts (modules/SHEET_LAYOUT.md in the data repo): a module places values and roll buttons on
// the Companion's surfaces with a whitelist of HTML elements plus a few Companion elements. Layouts come
// from other authors, so this reads them into plain nodes and refuses anything off the list: no
// scripts, no event attributes, no links, no images but the portrait slot. Nothing here touches the DOM.

import { parse as parseDice } from '../dice';

export class LayoutError extends Error {}

export type Print = 'only' | 'never';

interface Common {
  // Classes from the layout, and classes switched on by a value: "over:me.carry.encumbered".
  cls: string;
  when: { cls: string; key: string }[];
  print?: Print;
  // hexmarch-title="a.hint": a tooltip from a value (UI rule: explanations in tooltips).
  title?: string;
}

export type LNode =
  | { t: 'text'; text: string }
  | ({ t: 'el'; tag: string; children: LNode[] } & Common)
  | ({ t: 'value'; key: string; format?: 'signed'; fallback?: string } & Common)
  | ({ t: 'roll'; check: Check; key: string; label?: string; min?: number; children: LNode[] } & Common)
  | ({ t: 'action'; do: Action; key?: string; off?: string; children: LNode[] } & Common)
  // Changes a value the Companion lets layouts edit (me.hp): add "by" to it, or set it "to" a number or another value
  // (Heph 2026-12-12: the ruleset owns its editors; the app gives only the pieces).
  // by: a whole number ("-5"), a value ("me.level", "-me.con"), or dice ("-1d6", "1d6+{me.con}": roll-and-change, the roll
  // goes in the log under label). kind says which.
  | ({ t: 'edit'; op: 'add'; key: string; by: string; kind: 'number' | 'value' | 'dice'; label?: string; children: LNode[] } & Common)
  | ({ t: 'edit'; op: 'set'; key: string; to: string; children: LNode[] } & Common)
  // A number box bound to an editable value; focus selects it when the popup opens.
  | ({ t: 'field'; key: string; label?: string; focus: boolean } & Common)
  // Closes the quick popup it sits in.
  | ({ t: 'close'; children: LNode[] } & Common)
  // Opens the picker for one of the rules' slots (a hand, armor); off disables it.
  | ({ t: 'pick'; slot: string; off?: string; children: LNode[] } & Common)
  // from: start at that entry (0-based), so a later page can carry on where a fixed form ran out of lines.
  | ({ t: 'each'; list: string; as: string; from?: number; max?: number; min?: number; more?: string; children: LNode[] } & Common)
  // over: true when the list has more than that many entries (a fixed form overflowing).
  | ({ t: 'if'; key: string; not: boolean; over?: number; children: LNode[] } & Common)
  | ({ t: 'portrait' } & Common)
  // A value in the minimal rich text (lib/richtext.ts: headings, bold, italics, underline, lines, links), drawn safely.
  | ({ t: 'rich'; key: string } & Common)
  | ({ t: 'ref'; ref: string; children: LNode[] } & Common)
  // A panel on the screen sheet that folds away (its <h2> is the heading it folds under); printed, a plain section.
  | ({ t: 'panel'; name: string; children: LNode[] } & Common)
  // One of the Companion's own editors, placed by the layout (the screen sheet's HP and armor box, inventory...).
  | ({ t: 'widget'; name: Widget } & Common)
  // A deep link (Heph 2026-12-09): opens the screen sheet at a panel ("inventory") or a spot in it ("inventory.hands");
  // with quick, a tap first opens the module's quick popup (layout/quick-<name>.html), which links on to the full editor.
  // key is handed to the popup (which slot or circle); off disables it.
  | ({ t: 'go'; to: string; quick?: string; key?: string; off?: string; children: LNode[] } & Common)
  // A spot inside a panel that a link can land on (to="panel.name").
  | ({ t: 'anchor'; name: string } & Common)
  // The picker for one of the rules' slots (rules.json "slots": a hand, armor, a ring): name is the slot's id; left
  // out, the slot the quick popup was opened for (the link's key).
  | ({ t: 'slot'; name?: string } & Common);

export const VERBS = ['roll', 'prepare', 'add', 'set', 'close', 'pick'];
export const PLAIN = new Set(['div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'strong', 'em', 'small', 'b', 'i', 'br', 'hr', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'header', 'footer', 'section']);
const VOID = new Set(['br', 'hr', 'hexmarch-portrait', 'hexmarch-widget', 'hexmarch-anchor', 'hexmarch-slot', 'hexmarch-field', 'hexmarch-rich']);
// The Companion's own rolls; any other check is one the rules name (rules.json "checks": "save", "skill"), a single
// lowercase word, rolled against the attribute whose id is the key.
export const CHECKS = ['attack', 'damage', 'dice'] as const;
export type Check = string;
const RULES_CHECK = /^[a-z][a-z0-9-]*$/;
// Taps that act on the character instead of rolling: prep uses a preparation (or prepares a spent one again). Editors and
// pickers are reached by deep links (hexmarch-go) instead. On paper they are plain text.
export const ACTIONS = ['prep'] as const;
export type Action = (typeof ACTIONS)[number];
// The Companion's own editors a layout can place (hexmarch-widget name="…"), for what the layout pieces can't build
// yet (Heph 2026-12-12: move everything we can to the ruleset): effects = temporary boosts; levelup = the Level up
// button, its steps and taking a second class; magic = lists and preparations; gear = inventory, magic items and notes;
// retinue = followers; prep-picker = what fills a prepared slot (the circle the link's key names). Slots (hands,
// armor, worn items) have their own element, hexmarch-slot, and verb="pick".
export const WIDGETS = ['effects', 'levelup', 'magic', 'gear', 'retinue', 'prep-picker'] as const;
export type Widget = (typeof WIDGETS)[number];

const KEY = /^[a-zA-Z][\w]*(\.[\w]+)*$/;
// A deep link's target: a panel, or panel.spot.
export const LINK = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)?$/;
const CLASS = /^[a-zA-Z][\w-]*$/;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', times: '×', minus: '−' };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

interface Tag { name: string; attrs: Record<string, string>; close: boolean; selfClose: boolean; line: number }

// A small, strict tokenizer: tags, text and comments. Attribute values are quoted.
function* tokens(src: string): Generator<Tag | { text: string }> {
  let i = 0;
  const line = (at: number) => src.slice(0, at).split('\n').length;
  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) throw new LayoutError(`line ${line(i)}: a comment is never closed`);
      i = end + 3;
      continue;
    }
    if (src[i] === '<') {
      const m = /^<(\/?)([a-zA-Z][\w-]*)((?:\s+[a-zA-Z][\w-]*(?:\s*=\s*"[^"]*")?)*)\s*(\/?)>/.exec(src.slice(i));
      if (!m) throw new LayoutError(`line ${line(i)}: can't read the tag starting "${src.slice(i, i + 24)}"`);
      const attrs: Record<string, string> = {};
      for (const a of m[3].matchAll(/([a-zA-Z][\w-]*)(?:\s*=\s*"([^"]*)")?/g)) {
        const name = a[1].toLowerCase();
        if (name in attrs) throw new LayoutError(`line ${line(i)}: "${name}" given twice`);
        attrs[name] = decode(a[2] ?? '');
      }
      yield { name: m[2].toLowerCase(), attrs, close: m[1] === '/', selfClose: m[4] === '/', line: line(i) };
      i += m[0].length;
      continue;
    }
    const next = src.indexOf('<', i);
    const text = src.slice(i, next < 0 ? src.length : next);
    if (text) yield { text: decode(text) };
    i = next < 0 ? src.length : next;
  }
}

function common(tag: Tag, allowed: string[]): Common {
  for (const a of Object.keys(tag.attrs)) {
    if (!['class', 'data-print', 'hexmarch-class', 'hexmarch-title', ...allowed].includes(a)) throw new LayoutError(`line ${tag.line}: <${tag.name}> can't have "${a}"`);
  }
  const cls = (tag.attrs.class ?? '').split(/\s+/).filter(Boolean);
  for (const c of cls) if (!CLASS.test(c)) throw new LayoutError(`line ${tag.line}: "${c}" isn't a class name`);
  const when = (tag.attrs['hexmarch-class'] ?? '').split(/\s+/).filter(Boolean).map((w) => {
    const [c, key] = w.split(':');
    if (!c || !CLASS.test(c) || !key || !KEY.test(key)) throw new LayoutError(`line ${tag.line}: hexmarch-class "${w}" should read class:value`);
    return { cls: c, key };
  });
  const print = tag.attrs['data-print'];
  if (print !== undefined && print !== 'only' && print !== 'never') throw new LayoutError(`line ${tag.line}: data-print is "only" or "never"`);
  const title = tag.attrs['hexmarch-title'];
  if (title !== undefined && !KEY.test(title)) throw new LayoutError(`line ${tag.line}: hexmarch-title="${title}" isn't a value name`);
  return { cls: cls.join(' '), when, ...(print ? { print } : {}), ...(title ? { title } : {}) };
}

function key(tag: Tag, attr: string, required = true): string {
  const k = tag.attrs[attr];
  if (k === undefined) {
    if (required) throw new LayoutError(`line ${tag.line}: <${tag.name}> needs ${attr}="…"`);
    return '';
  }
  if (!KEY.test(k)) throw new LayoutError(`line ${tag.line}: ${attr}="${k}" isn't a value name`);
  return k;
}

function count(tag: Tag, attr: string): number | undefined {
  const v = tag.attrs[attr];
  if (v === undefined) return undefined;
  if (!/^\d{1,3}$/.test(v)) throw new LayoutError(`line ${tag.line}: ${attr} should be a whole number`);
  return Number(v);
}

function node(tag: Tag, children: LNode[]): LNode {
  const n = tag.name;
  if (PLAIN.has(n)) return { t: 'el', tag: n, children, ...common(tag, []) };
  switch (n) {
    case 'hexmarch-value': {
      const format = tag.attrs.format;
      if (format !== undefined && format !== 'signed') throw new LayoutError(`line ${tag.line}: format is "signed" or left out`);
      return { t: 'value', key: key(tag, 'key'), ...(format ? { format } : {}), ...(tag.attrs.empty !== undefined ? { fallback: tag.attrs.empty } : {}), ...common(tag, ['key', 'format', 'empty']) };
    }
    case 'hexmarch-roll': {
      const check = tag.attrs.check ?? '';
      if (!RULES_CHECK.test(check)) throw new LayoutError(`line ${tag.line}: check is one of ${CHECKS.join(', ')}, or a check the rules name (one lowercase word)`);
      return { t: 'roll', check, key: key(tag, 'key'), ...(tag.attrs.label !== undefined ? { label: tag.attrs.label } : {}), ...(count(tag, 'min') !== undefined ? { min: count(tag, 'min') } : {}), children, ...common(tag, ['check', 'key', 'label', 'min']) };
    }
    // Every layout button is a verb on a target (Heph 2026-12-09). Built so far: roll (what <hexmarch-roll> is short
    // for) and prepare (<hexmarch-action do="prep">); spend, refresh and set come with resources.
    case 'hexmarch-do': {
      const { verb, ...attrs } = tag.attrs;
      if (verb === 'roll') return node({ ...tag, name: 'hexmarch-roll', attrs }, children);
      if (verb === 'prepare') return node({ ...tag, name: 'hexmarch-action', attrs: { ...attrs, do: 'prep' } }, children);
      if (verb === 'add') {
        const by = (attrs.by ?? '').trim();
        const bad = () => new LayoutError(`line ${tag.line}: verb="add" needs by="…": a whole number, a value ("me.level", "-me.con") or dice ("-1d6", "1d6+{me.con}")`);
        let kind: 'number' | 'value' | 'dice';
        if (/^[+-]?\d+$/.test(by)) { if (Number(by) === 0) throw bad(); kind = 'number'; }
        else if (KEY.test(by.replace(/^-/, ''))) kind = 'value';
        else {
          // Values in braces count as numbers for the check.
          const plain = by.replace(/^[+-]/, '').replace(/\{([^{}]*)\}/g, (m, k: string) => { if (!KEY.test(k)) throw bad(); return '0'; });
          try { parseDice(plain); } catch { throw bad(); }
          if (!/d/i.test(plain)) throw bad();
          kind = 'dice';
        }
        return { t: 'edit', op: 'add', key: key(tag, 'key'), by, kind, ...(attrs.label !== undefined ? { label: attrs.label } : {}), children, ...common(tag, ['verb', 'key', 'by', 'label']) };
      }
      if (verb === 'set') {
        const to = attrs.to ?? '';
        if (!/^-?\d+$/.test(to) && !KEY.test(to)) throw new LayoutError(`line ${tag.line}: verb="set" needs to="…", a whole number or a value's key`);
        return { t: 'edit', op: 'set', key: key(tag, 'key'), to, children, ...common(tag, ['verb', 'key', 'to']) };
      }
      if (verb === 'close') return { t: 'close', children, ...common(tag, ['verb']) };
      if (verb === 'pick') {
        const slot = attrs.slot ?? '';
        if (!/^[A-Za-z][\w-]*$/.test(slot)) throw new LayoutError(`line ${tag.line}: verb="pick" needs slot="…", a slot id from the rules`);
        const off = key(tag, 'off', false);
        return { t: 'pick', slot, ...(off ? { off } : {}), children, ...common(tag, ['verb', 'slot', 'off']) };
      }
      throw new LayoutError(`line ${tag.line}: verb is one of ${VERBS.join(', ')}`);
    }
    case 'hexmarch-action': {
      const act = tag.attrs.do as Action;
      if (!ACTIONS.includes(act)) throw new LayoutError(`line ${tag.line}: do is one of ${ACTIONS.join(', ')}`);
      const k = key(tag, 'key', false);
      const off = key(tag, 'off', false);
      return { t: 'action', do: act, ...(k ? { key: k } : {}), ...(off ? { off } : {}), children, ...common(tag, ['do', 'key', 'off']) };
    }
    case 'hexmarch-each': {
      const as = tag.attrs.as ?? '';
      if (!/^[a-z]\w*$/.test(as) || ['stats', 'gear', 'knowledge', 'flavor', 'd', 'frame'].includes(as)) throw new LayoutError(`line ${tag.line}: as="${as}" should be a short new name`);
      const more = tag.attrs.more;
      // group="abilities" is the rules' attribute group of that id (me.groups.abilities).
      const group = tag.attrs.group;
      if (group !== undefined && !RULES_CHECK.test(group)) throw new LayoutError(`line ${tag.line}: group="${group}" isn't a group id`);
      return {
        t: 'each', list: group !== undefined ? `me.groups.${group}` : key(tag, 'list'), as, children,
        ...(count(tag, 'from') !== undefined ? { from: count(tag, 'from') } : {}),
        ...(count(tag, 'max') !== undefined ? { max: count(tag, 'max') } : {}),
        ...(count(tag, 'min') !== undefined ? { min: count(tag, 'min') } : {}),
        ...(more !== undefined ? { more } : {}),
        ...common(tag, ['list', 'group', 'as', 'from', 'max', 'min', 'more'])
      };
    }
    case 'hexmarch-if':
      return { t: 'if', key: key(tag, 'key'), not: 'not' in tag.attrs, ...(count(tag, 'over') !== undefined ? { over: count(tag, 'over') } : {}), children, ...common(tag, ['key', 'not', 'over']) };
    case 'hexmarch-field':
      return { t: 'field', key: key(tag, 'key'), ...(tag.attrs.label !== undefined ? { label: tag.attrs.label } : {}), focus: 'focus' in tag.attrs, ...common(tag, ['key', 'label', 'focus']) };
    case 'hexmarch-portrait':
      return { t: 'portrait', ...common(tag, []) };
    case 'hexmarch-rich':
      return { t: 'rich', key: key(tag, 'key'), ...common(tag, ['key']) };
    case 'hexmarch-panel': {
      const name = tag.attrs.name ?? '';
      if (!RULES_CHECK.test(name)) throw new LayoutError(`line ${tag.line}: <hexmarch-panel> needs name="…", one lowercase word`);
      return { t: 'panel', name, children, ...common(tag, ['name']) };
    }
    case 'hexmarch-slot': {
      const name = tag.attrs.name;
      if (name !== undefined && !/^[A-Za-z][\w-]*$/.test(name)) throw new LayoutError(`line ${tag.line}: <hexmarch-slot> name is a slot id from the rules`);
      return { t: 'slot', ...(name ? { name } : {}), ...common(tag, ['name']) };
    }
    case 'hexmarch-widget': {
      const w = tag.attrs.name as Widget;
      if (!WIDGETS.includes(w)) throw new LayoutError(`line ${tag.line}: name is one of ${WIDGETS.join(', ')}`);
      return { t: 'widget', name: w, ...common(tag, ['name']) };
    }
    case 'hexmarch-go': {
      const to = tag.attrs.to ?? '';
      if (!LINK.test(to)) throw new LayoutError(`line ${tag.line}: to="${to}" should name a panel, or panel.spot`);
      const quick = tag.attrs.quick;
      if (quick !== undefined && !RULES_CHECK.test(quick)) throw new LayoutError(`line ${tag.line}: quick="${quick}" should be lowercase words joined by hyphens`);
      const k = key(tag, 'key', false);
      const off = key(tag, 'off', false);
      return { t: 'go', to, ...(quick ? { quick } : {}), ...(k ? { key: k } : {}), ...(off ? { off } : {}), children, ...common(tag, ['to', 'quick', 'key', 'off']) };
    }
    case 'hexmarch-anchor': {
      const name = tag.attrs.name ?? '';
      if (!RULES_CHECK.test(name)) throw new LayoutError(`line ${tag.line}: <hexmarch-anchor> needs name="…", lowercase words joined by hyphens`);
      return { t: 'anchor', name, ...common(tag, ['name']) };
    }
    case 'hexmarch-page-ref': {
      const ref = tag.attrs.ref ?? '';
      if (!KEY.test(ref) && !/^[\w:-]+$/.test(ref)) throw new LayoutError(`line ${tag.line}: ref="${ref}" isn't a page reference`);
      return { t: 'ref', ref, children, ...common(tag, ['ref']) };
    }
  }
  throw new LayoutError(`line ${tag.line}: <${n}> isn't allowed in a layout`);
}

// Reads a layout file into nodes, or throws a LayoutError naming the line.
export function parseLayout(src: string): LNode[] {
  const root: LNode[] = [];
  const stack: { tag: Tag; children: LNode[] }[] = [];
  const out = () => (stack.length ? stack[stack.length - 1].children : root);
  for (const tk of tokens(src)) {
    if ('text' in tk) {
      // Whitespace between tags is layout noise; runs of it inside text become one space.
      // As in HTML (and Svelte), whitespace between two siblings is one space; at either end of
      // an element it goes.
      const text = tk.text.replace(/[ \t\r\n]+/g, ' ');
      if (text.trim()) out().push({ t: 'text', text: out().length ? text : text.trimStart() });
      else if (out().length) out().push({ t: 'text', text: ' ' });
      continue;
    }
    if (tk.close) {
      // <hexmarch-portrait></hexmarch-portrait> and <br></br> close themselves already.
      if (VOID.has(tk.name)) continue;
      const top = stack.pop();
      if (!top || top.tag.name !== tk.name) throw new LayoutError(`line ${tk.line}: </${tk.name}> doesn't close ${top ? `<${top.tag.name}> from line ${top.tag.line}` : 'anything'}`);
      out().push(node(top.tag, trimEnd(top.children)));
      continue;
    }
    if (VOID.has(tk.name) || tk.selfClose) {
      out().push(node(tk, []));
      continue;
    }
    stack.push({ tag: tk, children: [] });
  }
  if (stack.length) throw new LayoutError(`line ${stack[stack.length - 1].tag.line}: <${stack[stack.length - 1].tag.name}> is never closed`);
  return trimEnd(root);
}

function trimEnd(list: LNode[]): LNode[] {
  while (list.length) {
    const last = list[list.length - 1];
    if (last.t !== 'text') break;
    const text = last.text.trimEnd();
    if (text) {
      list[list.length - 1] = { t: 'text', text };
      break;
    }
    list.pop();
  }
  return list;
}

// Every value name a layout uses, with the names an hexmarch-each brings into scope, for the load check.
export function keysIn(nodes: LNode[], local: Set<string> = new Set()): { key: string; local: boolean }[] {
  const out: { key: string; local: boolean }[] = [];
  const add = (k: string) => out.push({ key: k, local: local.has(k.split('.')[0]) });
  for (const n of nodes) {
    if (n.t === 'text') continue;
    if (n.t !== 'el' && n.t !== 'portrait' && n.t !== 'ref' && n.t !== 'panel' && n.t !== 'widget' && n.t !== 'anchor' && n.t !== 'slot') {
      if (n.t === 'each') add(n.list);
      else if ('key' in n && n.key) add(n.key);
      if ((n.t === 'action' || n.t === 'go') && n.off) add(n.off);
    }
    for (const w of n.when) add(w.key);
    if (n.title) add(n.title);
    if ('children' in n) out.push(...keysIn(n.children, n.t === 'each' ? new Set([...local, n.as]) : local));
  }
  return out;
}

// Every deep link a layout makes (hexmarch-go), and every panel and spot it offers (hexmarch-panel, hexmarch-anchor), for
// the load check: a link must land on a panel or panel.spot the screen layout has, and its quick popup must exist.
export function linksIn(nodes: LNode[], panel = ''): { links: { to: string; quick?: string }[]; targets: string[] } {
  const links: { to: string; quick?: string }[] = [];
  const targets: string[] = [];
  for (const n of nodes) {
    if (n.t === 'text') continue;
    if (n.t === 'go') links.push({ to: n.to, ...(n.quick ? { quick: n.quick } : {}) });
    if (n.t === 'panel') targets.push(n.name);
    if (n.t === 'anchor' && panel) targets.push(`${panel}.${n.name}`);
    if ('children' in n) {
      const inner = linksIn(n.children, n.t === 'panel' ? n.name : panel);
      links.push(...inner.links);
      targets.push(...inner.targets);
    }
  }
  return { links, targets };
}
