// Fills a rules module's name format (rules.json "names"): {token} is replaced by that token's text,
// {a|b} by the first of them that isn't empty, and a [bracketed part] is left out when any token in it is
// empty. "Level {level} {origin}[ ({form})] {class}" gives "Level 3 Elf Fighter / Druid", or
// "Level 3 Faun (Goat) Fighter" when the character has a form. Tokens it doesn't know are empty.
export type NameTokens = Record<string, string | number | undefined | null>;

export function fillName(format: string, tokens: NameTokens): string {
  const fill = (text: string): { text: string; empty: boolean } => {
    let empty = false;
    const out = text.replace(/\{([^{}]*)\}/g, (_, keys: string) => {
      const value = keys.split('|').map((k) => tokens[k.trim()]).find((v) => v !== undefined && v !== null && String(v) !== '');
      if (value === undefined) empty = true;
      return value === undefined ? '' : String(value);
    });
    return { text: out, empty };
  };
  const whole = format.replace(/\[([^[\]]*)\]/g, (_, part: string) => {
    const f = fill(part);
    return f.empty ? '' : f.text;
  });
  return fill(whole).text.replace(/\s{2,}/g, ' ').trim();
}

// Every {token} a format uses, for checking a module's formats on load.
export function nameTokens(format: string): string[] {
  return [...format.matchAll(/\{([^{}]*)\}/g)].flatMap((m) => m[1].split('|').map((k) => k.trim()));
}

// The tokens each of rules.json "names" formats can use ("classes" is plain text between class names). Character
// and follower formats can also read {me.<id>}: any of the character's attributes, or level, class, origin.
export const NAME_TOKENS: Record<string, string[]> = {
  origin: ['origin', 'subtype', 'form'],
  character: ['level', 'origin', 'originname', 'subtype', 'form', 'class'],
  follower: ['level', 'origin', 'originname', 'subtype', 'form', 'class'],
  class: ['level', 'origin', 'originname', 'subtype', 'form', 'class'],
  beast: ['hd']
};
