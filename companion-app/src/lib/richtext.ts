// Minimal rich text for a character's "Notes, feats, spells" (Heph 2026-12-23): headings, bold, italics, underline,
// a line across, and links. Stored as plain text with a few marks, so old notes read as they always did:
//   # Heading / ## Smaller heading      (a line of its own)
//   ---                                 (a line of its own: a line across)
//   **bold**  *italics*  __underline__  [words](https://…)
// Read into plain nodes here; the app draws them as elements, never as HTML, so nothing in a note can run.

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'b' | 'i' | 'u'; children: Inline[] }
  | { t: 'link'; href: string; children: Inline[] };

export type Block =
  | { t: 'h'; level: 1 | 2; children: Inline[] }
  | { t: 'hr' }
  // A paragraph: lines kept apart as they were typed.
  | { t: 'p'; lines: Inline[][] };

// Only web and mail links open; anything else (javascript:, data:…) stays as text.
export const SAFE_HREF = /^(https?:\/\/|mailto:)[^\s<>"]+$/i;

const MARKS: { open: string; t: 'b' | 'i' | 'u' }[] = [
  { open: '**', t: 'b' },
  { open: '__', t: 'u' },
  { open: '*', t: 'i' }
];

export function inline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', text });
    text = '';
  };
  let i = 0;
  while (i < src.length) {
    // [words](url)
    if (src[i] === '[') {
      const close = src.indexOf('](', i + 1);
      const end = close < 0 ? -1 : src.indexOf(')', close + 2);
      if (close > i && end > close) {
        const href = src.slice(close + 2, end).trim();
        if (SAFE_HREF.test(href)) {
          flush();
          out.push({ t: 'link', href, children: inline(src.slice(i + 1, close)) });
          i = end + 1;
          continue;
        }
      }
    }
    const mark = MARKS.find((m) => src.startsWith(m.open, i));
    if (mark) {
      const end = src.indexOf(mark.open, i + mark.open.length);
      // A mark needs something inside it, not starting with a space ("2 * 3 * 4" stays as typed).
      if (end > i + mark.open.length && !/\s/.test(src[i + mark.open.length])) {
        flush();
        out.push({ t: mark.t, children: inline(src.slice(i + mark.open.length, end)) });
        i = end + mark.open.length;
        continue;
      }
    }
    text += src[i];
    i++;
  }
  flush();
  return out;
}

export function richText(src: string): Block[] {
  const blocks: Block[] = [];
  let para: Inline[][] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: 'p', lines: para });
    para = [];
  };
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const h = /^(#{1,2})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ t: 'h', level: h[1].length as 1 | 2, children: inline(h[2]) });
    } else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      blocks.push({ t: 'hr' });
    } else if (!line.trim()) flush();
    else para.push(inline(line));
  }
  flush();
  return blocks;
}

// The words alone, for a one-line summary or a search.
export function plainText(src: string): string {
  const walk = (xs: Inline[]): string => xs.map((x) => (x.t === 'text' ? x.text : walk(x.children))).join('');
  return richText(src)
    .map((b) => (b.t === 'hr' ? '' : b.t === 'h' ? walk(b.children) : b.lines.map(walk).join(' ')))
    .filter(Boolean)
    .join('\n');
}

// Wraps the selection [from, to) of text in a mark ("**"), or puts a block mark ("# ", "---") on its own line.
// Returns the new text and where the selection goes.
export function applyMark(text: string, from: number, to: number, mark: 'b' | 'i' | 'u' | 'h' | 'hr' | 'link', href = ''): { text: string; from: number; to: number } {
  const sel = text.slice(from, to);
  if (mark === 'b' || mark === 'i' || mark === 'u') {
    const m = mark === 'b' ? '**' : mark === 'u' ? '__' : '*';
    const inner = sel || (mark === 'b' ? 'bold' : mark === 'u' ? 'underlined' : 'italics');
    return { text: text.slice(0, from) + m + inner + m + text.slice(to), from: from + m.length, to: from + m.length + inner.length };
  }
  if (mark === 'link') {
    const words = sel || href;
    const ins = `[${words}](${href})`;
    return { text: text.slice(0, from) + ins + text.slice(to), from: from + 1, to: from + 1 + words.length };
  }
  // Block marks start a line of their own.
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  if (mark === 'h') {
    const bare = text.slice(lineStart).replace(/^#{1,2}\s+/, '');
    const had = text.length - lineStart - bare.length;
    const ins = '# ';
    return { text: text.slice(0, lineStart) + ins + bare, from: from - had + ins.length, to: to - had + ins.length };
  }
  const before = text.slice(0, from);
  const pre = before && !before.endsWith('\n') ? '\n' : '';
  const after = text.slice(to);
  const post = after.startsWith('\n') ? '' : '\n';
  const ins = `${pre}---${post}`;
  const at = from + ins.length;
  return { text: before + ins + after, from: at, to: at };
}
