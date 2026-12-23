import { describe, expect, it } from 'vitest';
import { applyMark, inline, plainText, richText } from './richtext';

describe('notes rich text', () => {
  it('reads headings, lines, paragraphs and marks', () => {
    expect(richText('# Feats\nCleave **twice** a *day*\n__never__ alone\n\n---\n## Spells')).toEqual([
      { t: 'h', level: 1, children: [{ t: 'text', text: 'Feats' }] },
      { t: 'p', lines: [
        [{ t: 'text', text: 'Cleave ' }, { t: 'b', children: [{ t: 'text', text: 'twice' }] }, { t: 'text', text: ' a ' }, { t: 'i', children: [{ t: 'text', text: 'day' }] }],
        [{ t: 'u', children: [{ t: 'text', text: 'never' }] }, { t: 'text', text: ' alone' }]
      ] },
      { t: 'hr' },
      { t: 'h', level: 2, children: [{ t: 'text', text: 'Spells' }] }
    ]);
  });

  it('keeps plain notes as typed, and arithmetic stays arithmetic', () => {
    expect(richText('Owes the miller 3 gp.\nHates goats')).toEqual([{ t: 'p', lines: [[{ t: 'text', text: 'Owes the miller 3 gp.' }], [{ t: 'text', text: 'Hates goats' }]] }]);
    expect(inline('2 * 3 * 4')).toEqual([{ t: 'text', text: '2 * 3 * 4' }]);
    expect(inline('my_old_name')).toEqual([{ t: 'text', text: 'my_old_name' }]);
  });

  it('opens only web and mail links', () => {
    expect(inline('[wiki](https://example.org/x)')).toEqual([{ t: 'link', href: 'https://example.org/x', children: [{ t: 'text', text: 'wiki' }] }]);
    expect(inline('[x](javascript:alert(1))')[0].t).toBe('text');
    expect(inline('[x](data:text/html,hi)')[0].t).toBe('text');
  });

  it('puts marks in around the selection', () => {
    expect(applyMark('a word here', 2, 6, 'b')).toEqual({ text: 'a **word** here', from: 4, to: 8 });
    expect(applyMark('a word', 2, 6, 'u').text).toBe('a __word__');
    expect(applyMark('one\ntwo', 5, 5, 'h').text).toBe('one\n# two');
    expect(applyMark('one\n# two', 7, 7, 'h').text).toBe('one\n# two');
    expect(applyMark('onetwo', 3, 3, 'hr').text).toBe('one\n---\ntwo');
    expect(applyMark('see map', 4, 7, 'link', 'https://x.org').text).toBe('see [map](https://x.org)');
    expect(plainText('# A\n**b** c')).toBe('A\nb c');
  });
});
