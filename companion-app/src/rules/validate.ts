// Checks a rules module before the Companion uses it (Heph 2026-12-09: "we need a type validator"). Three layers,
// cheapest first; JSON schemas per format come later:
//
//   1. declared fields: a group's "fields" say which of its items' fields point at another group
//      ({"ability": "abilities"}), so a typo in data ("dexx") is caught, and me[this.ability] is known to be safe.
//   2. formulas, statically: every name is one the rules declare (me.<attribute>, me.level, me.class,
//      this.<field every item has>, mechanics.<key>), functions get the right number of arguments, the result has
//      the attribute's type, and derived attributes don't depend on each other in a circle. Unknown names say
//      "did you mean".
//   3. a dry run: every derived attribute worked out at every level with every recorded score at the bottom and the
//      top of its range, which finds what types can't (a lookup table with a missing row).
//
// Errors mean the module can't be used; warnings are shown and the module still loads.
import { FormulaError, formula, namedScope, parseFormula, type Node } from './formula';
import type { AttributeGroup, RulesetOptions } from './rules';
import { NAME_TOKENS, nameTokens } from './names';

// Where a slot kind's contents can come from (rules.json "slotKinds" source): what the app knows how to fill.
export const SLOT_SOURCES: string[] = ['items'];

export interface Issue {
  // Where it is: "attributes › saves › death › formula".
  where: string;
  message: string;
}
export interface Validation {
  errors: Issue[];
  warnings: Issue[];
}

type T = 'number' | 'string' | 'bool' | 'any';

// What the app puts in me for every character: its level, class id, the class's kinds (fighter, expert...) and hit die bonus.
const BUILT_IN_ME: Record<string, T> = { level: 'number', class: 'string', kinds: 'any', hitdiebonus: 'number', kindlevel: 'any', levelling: 'any', catchup: 'bool', origin: 'string', slots: 'any', pools: 'any', retinue: 'any' };
const ARITY: Record<string, [number, number]> = {
  if: [3, 3], min: [1, 99], max: [1, 99], floor: [1, 1], ceil: [1, 1], round: [1, 1], abs: [1, 1],
  clamp: [3, 3], mod: [2, 2], lookup: [2, 99], sum: [1, 1], count: [1, 1], has: [2, 2], try: [2, 2]
};
const NUMBER_TYPES = new Set(['score', 'target', 'track', 'rung']);
const typeOfGroup = (g: AttributeGroup): T => (NUMBER_TYPES.has(g.type) ? 'number' : g.type === 'flag' ? 'bool' : g.type === 'text' || g.type === 'choice' ? 'string' : 'any');
const typeOfValue = (v: unknown): T => (typeof v === 'number' ? 'number' : typeof v === 'string' ? 'string' : typeof v === 'boolean' ? 'bool' : 'any');

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function didYouMean(name: string, options: string[]): string {
  const best = options.map((o) => [o, distance(name, o)] as const).sort((x, y) => x[1] - y[1])[0];
  return best && best[1] <= Math.max(2, Math.floor(name.length / 3)) ? `; did you mean "${best[0]}"?` : '';
}

// What a formula may name, and what each name's fields are.
interface Env {
  me: Record<string, T>;
  // The fields every item of the group has, with their type; a declared field points at a group.
  self?: Record<string, T | { group: string }>;
  mechanics: Record<string, unknown>;
  extra?: Record<string, T>;
  groups: AttributeGroup[];
  // The rules' named formulas, callable by name with one value (x).
  named?: string[];
}

interface Found {
  type: T;
  // The attributes it reads, for the dependency check.
  reads: string[];
}

function check(n: Node, env: Env, problems: string[]): Found {
  const reads: string[] = [];
  const go = (x: Node): T => {
    switch (x.k) {
      case 'lit': return typeOfValue(x.v);
      case 'list': x.items.forEach(go); return 'any';
      case 'name': {
        if (x.v === 'me' || x.v === 'this' || x.v === 'mechanics') { problems.push(`"${x.v}" needs a field after it, like ${x.v}.something`); return 'any'; }
        if (env.extra && x.v in env.extra) return env.extra[x.v];
        problems.push(`unknown name "${x.v}"${didYouMean(x.v, ['me', 'this', 'mechanics', ...Object.keys(env.extra ?? {})])}`);
        return 'any';
      }
      case 'get': {
        const root = x.of.k === 'name' ? x.of.v : undefined;
        const key = x.key.k === 'lit' ? String(x.key.v) : undefined;
        if (root === 'me') {
          if (key !== undefined) {
            if (key in env.me) { reads.push(key); return env.me[key]; }
            problems.push(`unknown "me.${key}"${didYouMean(key, Object.keys(env.me))}`);
            return 'any';
          }
          // me[this.field]: the field must be declared to point at a group, so every value is an attribute id.
          const inner = x.key;
          const field = inner.k === 'get' && inner.of.k === 'name' && inner.of.v === 'this' && inner.key.k === 'lit' ? String(inner.key.v) : undefined;
          const ref = field !== undefined ? env.self?.[field] : undefined;
          if (ref && typeof ref === 'object') {
            const g = env.groups.find((y) => y.group === ref.group);
            for (const it of g?.items ?? []) reads.push(it.id);
            return g ? typeOfGroup(g) : 'any';
          }
          problems.push(`me[...] needs a field declared in the group's "fields" (like me[this.ability] with "fields": {"ability": "abilities"})`);
          go(inner);
          return 'any';
        }
        if (root === 'this') {
          if (!env.self) { problems.push('"this" only works in a formula on an attribute'); return 'any'; }
          if (key !== undefined && key in env.self) { const t = env.self[key]; return typeof t === 'object' ? 'string' : t; }
          problems.push(`"this.${key ?? '[...]'}" isn't a field every item of the group has${key ? didYouMean(key, Object.keys(env.self)) : ''}`);
          return 'any';
        }
        if (root === 'mechanics') {
          if (key !== undefined && key in env.mechanics) return typeOfValue(env.mechanics[key]);
          problems.push(`unknown "mechanics.${key ?? '[...]'}"${key ? didYouMean(key, Object.keys(env.mechanics)) : ''}`);
          return 'any';
        }
        go(x.of);
        go(x.key);
        return 'any';
      }
      case 'un': {
        const t = go(x.a);
        if (x.op === '-' && t !== 'number' && t !== 'any') problems.push(`"-" needs a number, not ${t === 'bool' ? 'true/false' : 'text'}`);
        return x.op === 'not' ? 'bool' : 'number';
      }
      case 'bin': {
        const a = go(x.a);
        const b = go(x.b);
        if (['+', '-', '*', '/', '<', '<=', '>', '>='].includes(x.op))
          for (const t of [a, b]) if (t !== 'number' && t !== 'any') problems.push(`"${x.op}" needs numbers, not ${t === 'bool' ? 'true/false' : 'text'}`);
        return ['==', '!=', '<', '<=', '>', '>=', 'and', 'or'].includes(x.op) ? (x.op === 'and' || x.op === 'or' ? 'any' : 'bool') : 'number';
      }
      case 'call': {
        const f = x.f.toLowerCase();
        const args = x.args.map(go);
        const ar = ARITY[f] ?? (env.named?.includes(f) ? ([0, 1] as [number, number]) : undefined);
        if (!ar) { problems.push(`unknown function "${x.f}"${didYouMean(f, [...Object.keys(ARITY), ...(env.named ?? [])])}`); return 'any'; }
        if (args.length < ar[0] || args.length > ar[1]) problems.push(`${f}() takes ${ar[0] === ar[1] ? ar[0] : `${ar[0]} or more`} values, not ${args.length}`);
        if (f === 'if') return args[1] === args[2] ? args[1] : 'any';
        if (f === 'try') return args[0] === args[1] ? args[0] : 'any';
        if (f === 'lookup') return 'any';
        if (f === 'has') return 'bool';
        return 'number';
      }
    }
  };
  const type = go(n);
  return { type, reads };
}

export function validateRules(o: Pick<RulesetOptions, 'attributes' | 'formulas' | 'mechanics'> & Partial<Pick<RulesetOptions, 'hands' | 'load' | 'names' | 'slots' | 'slotKinds' | 'attacks' | 'classes' | 'retinue'>>): Validation {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const groups = o.attributes ?? [];
  const mechanics = (o.mechanics ?? {}) as unknown as Record<string, unknown>;
  const ids = new Map<string, string>();

  // Ids: single lowercase tokens (Heph 2026-12-09), unique across groups, since me.<id> names any of them.
  for (const g of groups) {
    if (!/^[a-z][a-z0-9-]*$/.test(g.group)) errors.push({ where: `attributes › ${g.group}`, message: 'a group id is one lowercase word, no spaces' });
    for (const it of g.items ?? []) {
      const where = `attributes › ${g.group} › ${it.id}`;
      if (!/^[a-z][a-z0-9-]*$/.test(String(it.id))) errors.push({ where, message: 'an id is one lowercase word, no spaces' });
      if (ids.has(it.id)) errors.push({ where, message: `"${it.id}" is also in ${ids.get(it.id)}; me.${it.id} must name one attribute` });
      else ids.set(it.id, g.group);
      if (it.id in BUILT_IN_ME) errors.push({ where, message: `"${it.id}" is taken: me.${it.id} is the character's own` });
    }
  }

  // 1. Declared fields point at real groups and real ids.
  const fieldsOf = (g: AttributeGroup) => g.fields ?? {};
  for (const g of groups) {
    for (const [field, target] of Object.entries(fieldsOf(g))) {
      const tg = groups.find((x) => x.group === target);
      if (!tg) { errors.push({ where: `attributes › ${g.group} › fields › ${field}`, message: `no group "${target}"${didYouMean(target, groups.map((x) => x.group))}` }); continue; }
      for (const it of g.items) {
        const v = it[field];
        if (v === undefined) continue;
        if (!tg.items.some((x) => x.id === v)) errors.push({ where: `attributes › ${g.group} › ${it.id} › ${field}`, message: `"${String(v)}" isn't in ${target}${didYouMean(String(v), tg.items.map((x) => x.id))}` });
      }
    }
  }

  // 2. Formulas, statically.
  // Keys starting with _ are notes ("_about"), not formulas.
  const formulas = Object.fromEntries(Object.entries(o.formulas ?? {}).filter(([k]) => !k.startsWith('_')));
  const named = Object.keys(formulas).map((k) => k.toLowerCase());
  const me: Record<string, T> = { ...BUILT_IN_ME };
  for (const g of groups) for (const it of g.items) me[it.id] = typeOfGroup(g);
  const deps = new Map<string, string[]>();
  const formulaOf = (g: AttributeGroup, it: AttributeGroup['items'][number]) => it.formula ?? g.formula;
  for (const g of groups) {
    const declared = fieldsOf(g);
    // The fields every item has.
    const self: Record<string, T | { group: string }> = {};
    const first = g.items[0] ?? { id: '', label: '' };
    for (const k of Object.keys(first)) {
      if (k === 'formula') continue;
      if (!g.items.every((it) => k in it)) continue;
      self[k] = declared[k] ? { group: declared[k] } : typeOfValue(first[k]);
    }
    if (g.formula && !g.derived) warnings.push({ where: `attributes › ${g.group}`, message: 'has a formula but isn\'t "derived": true, so it is recorded and the formula is ignored' });
    for (const it of g.items) {
      const src = formulaOf(g, it);
      const where = `attributes › ${g.group} › ${it.id}${it.formula ? '' : ' (group formula)'}`;
      if (!src) {
        if (g.derived) errors.push({ where, message: 'is derived but has no formula' });
        continue;
      }
      let n: Node;
      try { n = parseFormula(src); } catch (e) { errors.push({ where, message: (e as Error).message }); continue; }
      const problems: string[] = [];
      const { type, reads } = check(n, { me, self, mechanics, groups, named }, problems);
      for (const p of problems) errors.push({ where, message: p });
      const want = typeOfGroup(g);
      if (want !== 'any' && type !== 'any' && type !== want) errors.push({ where, message: `gives ${type === 'bool' ? 'true/false' : type === 'string' ? 'text' : 'a number'}, but ${g.group} are ${g.type}` });
      if (g.derived) deps.set(it.id, reads);
    }
  }
  // Circles between derived attributes.
  const seen = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string): string[] | undefined => {
    if (stack.includes(id)) return [...stack.slice(stack.indexOf(id)), id];
    if (seen.has(id) || !deps.has(id)) return undefined;
    stack.push(id);
    for (const d of deps.get(id)!) { const c = visit(d); if (c) return c; }
    stack.pop();
    seen.add(id);
    return undefined;
  };
  for (const id of deps.keys()) {
    const c = visit(id);
    if (c) { errors.push({ where: `attributes › ${ids.get(id)} › ${id}`, message: `depends on itself: ${c.map((x) => `me.${x}`).join(' → ')}` }); break; }
  }
  // Named formulas (E9's throw: x = ability + level).
  for (const [name, src] of Object.entries(formulas)) {
    const where = `formulas › ${name}`;
    let n: Node;
    try { n = parseFormula(src); } catch (e) { errors.push({ where, message: (e as Error).message }); continue; }
    const problems: string[] = [];
    check(n, { me, mechanics, groups, named, extra: { x: 'number' } }, problems);
    for (const p of problems) errors.push({ where, message: p });
  }
  // Formulas inside other blocks: what a damage row adds, where a load state starts.
  const inline: [string, string | undefined][] = [
    ...(o.hands?.damage ?? []).map((r, i): [string, string | undefined] => [`hands › damage › ${i + 1}`, r.add]),
    [`hands › unarmed`, o.hands?.unarmed?.add],
    ...(o.load ?? []).map((l, i): [string, string | undefined] => [`load › ${l.label ?? i + 1}`, l.over])
  ];
  for (const [where, src] of inline) {
    if (!src) continue;
    let n: Node;
    try { n = parseFormula(src); } catch (e) { errors.push({ where, message: (e as Error).message }); continue; }
    const problems: string[] = [];
    check(n, { me, mechanics, groups, named }, problems);
    for (const p of problems) errors.push({ where, message: p });
  }
  // Attacks: each pattern's formulas read the slots by id; each band's "when" reads band. A slot kind's fields
  // read item.
  const slotVars: Record<string, 'any'> = Object.fromEntries((o.slots ?? []).map((s) => [s.id, 'any' as const]));
  const handFormulas: [string, string | undefined, Record<string, 'any'>][] = [
    ...(o.attacks?.patterns ?? []).flatMap((p) => (['when', 'from', 'to', 'throw'] as const).map((k): [string, string | undefined, Record<string, 'any'>] => [`attacks › ${p.id} › ${k}`, p[k], slotVars])),
    ...(o.attacks?.bands ?? []).map((b, i): [string, string | undefined, Record<string, 'any'>] => [`attacks › bands › ${i + 1}`, b.when, { band: 'any' }]),
    ...Object.entries(o.slotKinds ?? {}).flatMap(([k, kind]) => Object.entries(kind.fields ?? {}).filter(([f]) => !f.startsWith('_')).map(([f, src]): [string, string | undefined, Record<string, 'any'>] => [`slotKinds › ${k} › ${f}`, src, { item: 'any' }]))
  ];
  // An attack's damage uses only the slots that hold weapons and {unarmed}; its uses and notes name slots.
  const weaponSlots = (o.slots ?? []).filter((s) => s.holds === 'weapon').map((s) => s.id);
  for (const p of o.attacks?.patterns ?? []) {
    const known = [...weaponSlots, 'unarmed'];
    for (const t of nameTokens(p.damage ?? '')) if (!known.includes(t)) errors.push({ where: `attacks › ${p.id} › damage`, message: `no "{${t}}"${didYouMean(t, known)}` });
    for (const u of [...(p.uses ?? []), ...Object.keys(p.notes ?? {})]) if (!(o.slots ?? []).some((s) => s.id === u)) errors.push({ where: `attacks › ${p.id}`, message: `no slot "${u}"${didYouMean(u, (o.slots ?? []).map((s) => s.id))}` });
  }
  for (const [where, src, extra] of handFormulas) {
    if (!src) continue;
    try {
      const problems: string[] = [];
      check(parseFormula(src), { me, mechanics, groups, named, extra }, problems);
      for (const p of problems) errors.push({ where, message: p });
    } catch (e) { errors.push({ where, message: (e as Error).message }); }
  }
  // Retinue kinds: each count is a formula over me; ids are one each; direct names a skill the rules have.
  const kindIds = new Set<string>();
  for (const k of o.retinue?.kinds ?? []) {
    const where = `retinue › ${k.id}`;
    if (kindIds.has(k.id)) errors.push({ where, message: 'two retinue kinds have this id' });
    kindIds.add(k.id);
    if (!k.label || !k.one) errors.push({ where, message: 'needs a "label" and a "one"' });
    if (k.count) {
      try {
        const problems: string[] = [];
        check(parseFormula(k.count), { me, mechanics, groups, named }, problems);
        for (const p of problems) errors.push({ where: `${where} › count`, message: p });
      } catch (e) { errors.push({ where: `${where} › count`, message: (e as Error).message }); }
    }
  }
  // Class resource effects: their "if" and "by" read me (slots included).
  for (const cls of o.classes ?? []) {
    for (const [i, e] of (cls.resources?.effects ?? []).entries()) {
      for (const k of ['if', 'by'] as const) {
        const src = e[k];
        if (!src) continue;
        const where = `classes › ${cls.id} › resources › effects › ${i + 1} › ${k}`;
        try {
          const problems: string[] = [];
          check(parseFormula(src), { me, mechanics, groups, named }, problems);
          for (const p of problems) errors.push({ where, message: p });
        } catch (e) { errors.push({ where, message: (e as Error).message }); }
      }
    }
  }
  // Slot kinds: each slot's kind is one the rules name, from a source the app knows.
  for (const [k, kind] of Object.entries(o.slotKinds ?? {})) {
    if (k.startsWith('_')) continue;
    if (!SLOT_SOURCES.includes(kind.source)) errors.push({ where: `slotKinds › ${k}`, message: `source is one of ${SLOT_SOURCES.join(', ')}` });
  }
  for (const s of o.slots ?? []) {
    if (s.kind && !o.slotKinds?.[s.kind]) errors.push({ where: `slots › ${s.id}`, message: `no slot kind "${s.kind}"${didYouMean(s.kind, Object.keys(o.slotKinds ?? {}))}` });
  }
  // Slots: what each accepts reads the item.
  for (const s of o.slots ?? []) {
    if (!s.accepts) continue;
    const where = `slots › ${s.id}`;
    try {
      const problems: string[] = [];
      check(parseFormula(s.accepts), { me, mechanics, groups, named, extra: { item: 'any' } }, problems);
      for (const p of problems) errors.push({ where, message: p });
    } catch (e) { errors.push({ where, message: (e as Error).message }); }
  }
  // Name formats: only the tokens each one is given.
  for (const [key, choice] of Object.entries(o.names ?? {})) {
    if (key.startsWith('_') || key === 'classes') continue;
    const known = NAME_TOKENS[key];
    if (!known) { warnings.push({ where: `names › ${key}`, message: `the apps don't use a "${key}" name${didYouMean(key, Object.keys(NAME_TOKENS))}` }); continue; }
    const readsMe = key === 'character' || key === 'follower' || key === 'class';
    const list = typeof choice === 'string' ? [{ format: choice, when: undefined }] : Array.isArray(choice) && readsMe ? choice : undefined;
    if (!list) { errors.push({ where: `names › ${key}`, message: readsMe ? 'is a format, or a list of {"when", "format"}' : 'is a format' }); continue; }
    list.forEach((c, i) => {
      const where = typeof choice === 'string' ? `names › ${key}` : `names › ${key} › ${i + 1}`;
      if (typeof c?.format !== 'string') { errors.push({ where, message: 'has no "format"' }); return; }
      if (c.when) {
        try {
          const problems: string[] = [];
          check(parseFormula(c.when), { me, mechanics, groups, named }, problems);
          for (const p of problems) errors.push({ where: `${where} › when`, message: p });
        } catch (e) { errors.push({ where: `${where} › when`, message: (e as Error).message }); }
      }
      const meIds = [...ids.keys(), ...Object.keys(BUILT_IN_ME)];
      for (const t of nameTokens(c.format)) {
        if (readsMe && t.startsWith('me.')) {
          if (!meIds.includes(t.slice(3))) errors.push({ where, message: `no me.${t.slice(3)}${didYouMean(t.slice(3), meIds)}` });
        } else if (!known.includes(t)) errors.push({ where, message: `no {${t}} here${didYouMean(t, known)}; it can use ${known.map((k) => `{${k}}`).join(' ')}${readsMe ? ' or {me.<id>}' : ''}` });
      }
    });
  }
  if (errors.length) return { errors, warnings };

  // 3. The dry run: every level, every recorded score at the bottom and top of its range.
  const recorded = groups.filter((g) => !g.derived);
  for (const end of [0, 1] as const) {
    for (let level = 1; level <= 20; level++) {
      const meValues: Record<string, unknown> = { level, class: '', kinds: [], hitdiebonus: 0, kindlevel: {}, levelling: [], catchup: false };
      for (const g of recorded) for (const it of g.items) meValues[it.id] = g.range ? g.range[end] : NUMBER_TYPES.has(g.type) ? 0 : '';
      for (const g of groups.filter((x) => x.derived)) {
        for (const it of g.items) {
          const src = formulaOf(g, it)!;
          const where = `attributes › ${g.group} › ${it.id}`;
          try {
            const v = formula(src, { ...namedScope(formulas, meValues, mechanics), this: it });
            if (g.range && typeof v === 'number' && (v < g.range[0] || v > g.range[1]))
              warnings.push({ where, message: `is ${v} at level ${level}, outside ${g.range[0]} to ${g.range[1]}` });
            meValues[it.id] = v;
          } catch (e) {
            if (!(e instanceof FormulaError)) throw e;
            errors.push({ where, message: `fails at level ${level} with every score at its ${end ? 'top' : 'bottom'}: ${e.message}` });
            return { errors, warnings };
          }
        }
      }
      // Named formulas too, with x at the same end (a throw of x = 0 or x = 20).
      for (const name of Object.keys(formulas)) {
        try {
          formula(`${name}(${end ? 20 : 0})`, namedScope(formulas, meValues, mechanics));
        } catch (e) {
          if (!(e instanceof FormulaError)) throw e;
          errors.push({ where: `formulas › ${name}`, message: `fails at level ${level} with every score at its ${end ? 'top' : 'bottom'}: ${e.message}` });
          return { errors, warnings };
        }
      }
    }
  }
  return { errors, warnings };
}
