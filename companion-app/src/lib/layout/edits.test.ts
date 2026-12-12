import { describe, expect, it } from 'vitest';
import { Character, defaultTalents, freshState } from '../character';
import { createSheet } from '../sheet';
import type { LogEntry } from '../checks';
import { characterEdits } from './edits';

const abilities = { con: 1, str: 0, dex: 0, int: 0, wis: 0, cha: 0 };

describe('layout edits (the ruleset builds its own HP popup, Heph 2026-12-12)', () => {
  it('sets HP through the damage taken, and rolls-and-changes with a logged roll', () => {
    const c = new Character(createSheet({ rules: 'e9', name: 'A', origin: 'human', classId: 'fighter', abilities, talentBase: defaultTalents(abilities) }), freshState());
    const log: LogEntry[] = [];
    let saved = 0;
    const edit = characterEdits(c, () => saved++, (e) => log.push(e));
    const max = c.hp;
    expect(edit.can('me.hp')).toBe(true);
    expect(edit.can('me.name')).toBe(false);
    edit.set('me.hp', max - 3);
    expect(c.state.damage).toBe(3);
    edit.roll('me.hp', '-1d6', 'Bitten');
    expect(log[0]).toMatchObject({ who: 'A', label: 'Bitten' });
    expect(c.state.damage).toBe(3 + log[0].total);
    edit.roll('me.hp', '1d6+20');
    expect(log[1].label).toBe('Hit points');
    expect(c.state.damage).toBe(0);
    expect(saved).toBe(3);
    edit.set('me.xpNow', 4);
    expect(c.data.class.xp).toBe(4);
    edit.set('me.xpNow', -2);
    expect(c.data.class.xp).toBe(0);
  });
});
