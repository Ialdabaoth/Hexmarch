// Formulas from the rules (Companion for now; can move to engine/ when another app needs it) (CHARACTER_MODEL.md section 1, SHEET_LAYOUT.md section 4): a small expression language
// the apps evaluate, so a rules module can say how a value is worked out without the app knowing the game
// (Heph 2026-12-09: "some attributes will need to be derived formulas"). Data, not code: no loops, no assignment,
// no access to anything but the names it is given.
//
//   numbers, 'strings', true, false, null
//   names and paths: me.level, me.con, me[this.ability], this.id (this = the attribute being worked out)
//   + - * /   == != < <= > >=   and or not   ( )
//   if(c, a, b)  min(..)  max(..)  floor(x)  ceil(x)  round(x)  abs(x)  clamp(x, lo, hi)
//   lookup(table, key, ...)  each key in turn: a range table [{max|min, ...}] finds its row, a keyed object its entry
//   (OSE, Heph 2026-12-09: lookup(saves, me.class, me.level, 'death')). Function names ignore case.
//   [a, b, ...] a list   sum(list)  count(list)  has(list, x)  try(expr, fallback)
//   the rules' named formulas, called by name with x: throw(me.str + me.level)
//
// An unknown name or a failed lookup is an error (FormulaError), never a silent zero; try() turns one into a fallback.

export class FormulaError extends Error {}

type Tok = { t: 'num' | 'str' | 'name' | 'op' | 'end'; v: string };
export type Node =
  | { k: 'lit'; v: unknown }
  | { k: 'name'; v: string }
  | { k: 'get'; of: Node; key: Node }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; f: string; args: Node[] }
  | { k: 'list'; items: Node[] };

const OPS = ['==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '(', ')', '[', ']', ',', '.'];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/\d/.test(c)) {
      const m = /^\d+(\.\d+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === "'" || c === '"') {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new FormulaError(`unclosed string in "${src}"`);
      out.push({ t: 'str', v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][\w-]*/.exec(src.slice(i))!;
      out.push({ t: 'name', v: m[0] });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new FormulaError(`unexpected "${c}" in "${src}"`);
    out.push({ t: 'op', v: op });
    i += op.length;
  }
  out.push({ t: 'end', v: '' });
  return out;
}

export function parseFormula(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const take = (v?: string) => {
    const t = toks[p];
    if (v !== undefined && t.v !== v) throw new FormulaError(`expected "${v}" in "${src}"`);
    p++;
    return t;
  };
  const isOp = (...vs: string[]) => (peek().t === 'op' || peek().t === 'name') && vs.includes(peek().v);

  function or(): Node {
    let a = and();
    while (isOp('or')) { take(); a = { k: 'bin', op: 'or', a, b: and() }; }
    return a;
  }
  function and(): Node {
    let a = not();
    while (isOp('and')) { take(); a = { k: 'bin', op: 'and', a, b: not() }; }
    return a;
  }
  function not(): Node {
    if (isOp('not')) { take(); return { k: 'un', op: 'not', a: not() }; }
    return cmp();
  }
  function cmp(): Node {
    let a = add();
    while (isOp('==', '!=', '<', '<=', '>', '>=')) { const op = take().v; a = { k: 'bin', op, a, b: add() }; }
    return a;
  }
  function add(): Node {
    let a = mul();
    while (isOp('+', '-')) { const op = take().v; a = { k: 'bin', op, a, b: mul() }; }
    return a;
  }
  function mul(): Node {
    let a = unary();
    while (isOp('*', '/')) { const op = take().v; a = { k: 'bin', op, a, b: unary() }; }
    return a;
  }
  function unary(): Node {
    if (isOp('-')) { take(); return { k: 'un', op: '-', a: unary() }; }
    return postfix(primary());
  }
  function postfix(n: Node): Node {
    for (;;) {
      if (isOp('.')) { take(); const t = take(); if (t.t !== 'name') throw new FormulaError(`expected a name after "." in "${src}"`); n = { k: 'get', of: n, key: { k: 'lit', v: t.v } }; }
      else if (isOp('[')) { take(); const key = or(); take(']'); n = { k: 'get', of: n, key }; }
      else return n;
    }
  }
  function primary(): Node {
    const t = take();
    if (t.t === 'num') return { k: 'lit', v: Number(t.v) };
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'op' && t.v === '(') { const n = or(); take(')'); return n; }
    if (t.t === 'op' && t.v === '[') {
      const items: Node[] = [];
      if (!isOp(']')) { items.push(or()); while (isOp(',')) { take(); items.push(or()); } }
      take(']');
      return { k: 'list', items };
    }
    if (t.t === 'name') {
      if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' };
      if (t.v === 'null') return { k: 'lit', v: null };
      if (isOp('(')) {
        take();
        const args: Node[] = [];
        if (!isOp(')')) { args.push(or()); while (isOp(',')) { take(); args.push(or()); } }
        take(')');
        return { k: 'call', f: t.v, args };
      }
      return { k: 'name', v: t.v };
    }
    throw new FormulaError(`unexpected "${t.v || 'end'}" in "${src}"`);
  }
  const n = or();
  if (peek().t !== 'end') throw new FormulaError(`unexpected "${peek().v}" in "${src}"`);
  return n;
}

const num = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || Number.isNaN(v)) throw new FormulaError(`${what} is not a number`);
  return v;
};

// A range table's row: the first whose max is at or above the key (and min at or below it).
function lookupOne(table: unknown, key: unknown): unknown {
  if (Array.isArray(table)) {
    const k = num(key, 'a lookup key');
    const row = table.find((r) => (r?.max === undefined || k <= r.max) && (r?.min === undefined || k >= r.min));
    if (row === undefined) throw new FormulaError(`no row for ${k}`);
    return row;
  }
  if (table && typeof table === 'object') {
    const v = (table as Record<string, unknown>)[String(key)];
    if (v === undefined) throw new FormulaError(`no entry "${String(key)}"`);
    return v;
  }
  throw new FormulaError('lookup needs a table');
}

function lookup(table: unknown, keys: unknown[]): unknown {
  return keys.reduce((t, k) => lookupOne(t, k), table);
}

function evaluate(n: Node, scope: Record<string, unknown>): unknown {
  switch (n.k) {
    case 'lit': return n.v;
    case 'list': return n.items.map((x) => evaluate(x, scope));
    case 'name':
      if (!(n.v in scope)) throw new FormulaError(`unknown name "${n.v}"`);
      return scope[n.v];
    case 'get': {
      const of = evaluate(n.of, scope);
      const key = evaluate(n.key, scope);
      if (of === null || typeof of !== 'object' || !Object.prototype.hasOwnProperty.call(of, String(key))) throw new FormulaError(`no "${String(key)}"`);
      return (of as Record<string, unknown>)[String(key)];
    }
    case 'un': {
      const a = evaluate(n.a, scope);
      return n.op === 'not' ? !a : -num(a, 'the value');
    }
    case 'bin': {
      if (n.op === 'and') return evaluate(n.a, scope) && evaluate(n.b, scope);
      if (n.op === 'or') return evaluate(n.a, scope) || evaluate(n.b, scope);
      const a = evaluate(n.a, scope);
      const b = evaluate(n.b, scope);
      switch (n.op) {
        case '==': return a === b;
        case '!=': return a !== b;
        case '<': return num(a, 'left') < num(b, 'right');
        case '<=': return num(a, 'left') <= num(b, 'right');
        case '>': return num(a, 'left') > num(b, 'right');
        case '>=': return num(a, 'left') >= num(b, 'right');
        case '+': return num(a, 'left') + num(b, 'right');
        case '-': return num(a, 'left') - num(b, 'right');
        case '*': return num(a, 'left') * num(b, 'right');
        case '/': return num(a, 'left') / num(b, 'right');
      }
      throw new FormulaError(`unknown operator ${n.op}`);
    }
    case 'call': {
      const f = n.f.toLowerCase();
      if (f === 'try') {
        try { return evaluate(n.args[0], scope); } catch (e) { if (e instanceof FormulaError) return evaluate(n.args[1], scope); throw e; }
      }
      if (f === 'if') return evaluate(n.args[0], scope) ? evaluate(n.args[1], scope) : evaluate(n.args[2], scope);
      const args = n.args.map((x) => evaluate(x, scope));
      const nums = () => args.map((x, i) => num(x, `${n.f}'s argument ${i + 1}`));
      switch (f) {
        case 'min': return Math.min(...nums());
        case 'max': return Math.max(...nums());
        case 'floor': return Math.floor(nums()[0]);
        case 'ceil': return Math.ceil(nums()[0]);
        case 'round': return Math.round(nums()[0]);
        case 'abs': return Math.abs(nums()[0]);
        // The remainder, always 0 or more: mod(me.level, 2) == 0 on even levels.
        case 'mod': { const [a, b] = nums(); return ((a % b) + b) % b; }
        case 'clamp': { const [x, lo, hi] = nums(); return Math.min(hi, Math.max(lo, x)); }
        case 'lookup': return lookup(args[0], args.slice(1));
        case 'sum': return (Array.isArray(args[0]) ? args[0] : Object.values(args[0] ?? {})).reduce((s: number, x) => s + num(x, 'a summed value'), 0);
        case 'count': return Array.isArray(args[0]) ? args[0].length : Object.keys(args[0] ?? {}).length;
        case 'has': return Array.isArray(args[0]) ? args[0].includes(args[1]) : !!args[0] && typeof args[0] === 'object' && Object.prototype.hasOwnProperty.call(args[0], String(args[1]));
      }
      // A named formula of the rules, handed in by namedScope.
      const fn = scope[f];
      if (typeof fn === 'function') return fn(...args);
      throw new FormulaError(`unknown function "${n.f}"`);
    }
  }
}

const parsed = new Map<string, Node>();

// Works out a formula with the given names in scope.
export function formula(src: string, scope: Record<string, unknown>): unknown {
  let n = parsed.get(src);
  if (!n) parsed.set(src, (n = parseFormula(src)));
  return evaluate(n, scope);
}

// The same, for a formula that must give a number.
export function formulaNumber(src: string, scope: Record<string, unknown>): number {
  return num(formula(src, scope), `"${src}"`);
}

// The scope for the rules' named formulas (rules.json "formulas"): me, mechanics, and each named formula as a
// function of x, so one can call another (E9 melee: throw(me.str + ...)). A formula that calls itself in a circle
// fails rather than running forever.
export function namedScope(formulas: Record<string, string>, me: Record<string, unknown>, mechanics: unknown, depth = 0): Record<string, unknown> {
  const fns: Record<string, (x?: unknown) => unknown> = {};
  for (const [name, src] of Object.entries(formulas)) {
    if (name.startsWith('_')) continue;
    fns[name.toLowerCase()] = (x?: unknown) => {
      if (depth > 20) throw new FormulaError(`"${name}" calls itself in a circle`);
      return formula(src, { ...namedScope(formulas, me, mechanics, depth + 1), x: x ?? 0 });
    };
  }
  return { me, mechanics, ...fns };
}
