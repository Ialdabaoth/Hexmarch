// Height and weight rolled at character creation (Heph 2026-12-23), from the rules' origin: "height" is dice in
// inches ("4d6+54"), "weight" a formula in pounds over the height H ("(2d6+H-45)x5", "(1d6+H)/2"). The result is a
// line put at the top of the character's notes.
import { rollDie, type Rng } from './dice';

// Rolls each NdM in an expression and works out the arithmetic (+ - x * / and brackets), with H the height.
// Throws on anything else, so a mistake in the rules shows instead of a wrong number.
export function rollFormula(expr: string, vars: Record<string, number> = {}, rng: Rng = Math.random): number {
  const src = expr
    .replace(/(\d*)d(\d+)/gi, (_m, n: string, s: string) => String(Array.from({ length: Number(n || 1) }, () => rollDie(Number(s), rng)).reduce((a, b) => a + b, 0)))
    .replace(/[x×](?=\s*[\d(])/gi, '*')
    .replace(/[A-Za-z]\w*/g, (k) => {
      if (!(k in vars)) throw new Error(`"${k}" isn't known in ${expr}`);
      return String(vars[k]);
    })
    .replace(/\s+/g, '');
  let i = 0;
  const peek = () => src[i];
  const num = (): number => {
    if (peek() === '(') {
      i++;
      const v = sum();
      if (src[i++] !== ')') throw new Error(`a bracket isn't closed in ${expr}`);
      return v;
    }
    if (peek() === '-') {
      i++;
      return -num();
    }
    const m = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (!m) throw new Error(`can't read ${expr}`);
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number => {
    let v = num();
    while (peek() === '*' || peek() === '/') v = src[i++] === '*' ? v * num() : v / num();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === '+' || peek() === '-') v = src[i++] === '+' ? v + product() : v - product();
    return v;
  };
  const v = sum();
  if (i !== src.length) throw new Error(`can't read ${expr}`);
  return v;
}

// 69 -> 5'9"
export const feetInches = (inches: number): string => `${Math.floor(inches / 12)}'${inches % 12}"`;

// "Height 5'9", weight 165 lb." for an origin (or its subtype, where that has its own figures); '' when the rules
// give no height.
export function rollStature(o: { height?: string; weight?: string } | undefined, rng: Rng = Math.random): string {
  if (!o?.height) return '';
  try {
    const h = Math.round(rollFormula(o.height, {}, rng));
    const w = o.weight ? Math.round(rollFormula(o.weight, { H: h }, rng)) : undefined;
    return `Height ${feetInches(h)}${w !== undefined ? `, weight ${w} lb` : ''}.`;
  } catch {
    return '';
  }
}
