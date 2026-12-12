// The values a layout may change with hexmarch-do verb="add" / "set" and hexmarch-field (Heph 2026-12-12: the ruleset
// owns the HP popup; the app only gives the pieces). Keyed by the scope key the layout names.
import type { Character } from '../character';
import { expressionRoll } from '../checks';
import type { LogEntry } from '../checks';

interface Editable {
  label: string;
  set: (value: number) => void;
}

function editables(c: Character): Record<string, Editable> {
  return {
    // Current HP is max HP minus damage taken (plus temporary HP effects), so a change is a change to the damage.
    'me.hp': { label: 'Hit points', set: (n) => { c.state.damage = Math.max(0, Math.min(2 * c.sheet.hp(), c.state.damage - (n - c.hp))); } },
    'me.xpNow': { label: 'Experience', set: (n) => { c.data.class.xp = Math.max(0, n); } }
  };
}

// What a layout frame's `edit` gets: `save` stores the change, `record` puts a roll-and-change roll in the log.
export function characterEdits(c: Character, save: () => void, record: (e: LogEntry) => void) {
  const all = editables(c);
  const current: Record<string, () => number> = { 'me.hp': () => c.hp, 'me.xpNow': () => c.data.class.xp };
  return {
    can: (key: string) => key in all,
    set: (key: string, value: number) => {
      const e = all[key];
      if (!e || !Number.isFinite(value)) return;
      e.set(Math.round(value));
      save();
    },
    // by="-1d6" takes the roll away, "1d6+1" adds it.
    roll: (key: string, dice: string, label?: string) => {
      const e = all[key];
      if (!e) return;
      const minus = dice.trim().startsWith('-');
      const entry = expressionRoll({ who: c.name, label: label ?? e.label, expression: dice.trim().replace(/^[+-]/, '') });
      record(entry);
      e.set(current[key]() + (minus ? -entry.total : entry.total));
      save();
    }
  };
}
