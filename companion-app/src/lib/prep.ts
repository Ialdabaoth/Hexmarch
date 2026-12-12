// Tapping and holding a preparation (hexmarch-action do="prep"), wherever a layout shows one: the card, the paper sheet.
import { app } from './app.svelte';
import { classLevel, meOf, type Character } from './character';
import type { Choice } from './hold.svelte';
import type { SheetView } from './render';
import { entriesOf, preparedOf, rankShort, slotCasts } from './resources';
import type { Preparation } from './sheet';
import { usePool } from './use';
import { atCircle, resolveMagic } from '../equipment/equipment';

// What holding preparation i offers: each cast its slot can be used as (the default first), with its card.
export function prepCasts(v: SheetView, i: number): Choice[] {
  const prep = v.prep;
  const p = prep ? entriesOf<Preparation>(v.c.data.resources, prep.pool.id)[i] : undefined;
  if (!prep || !p || p.spent) return [];
  return slotCasts(v.c.rules, prep.list, prep.pool, p, meOf(v.c)).map((m) => {
    const found = m.ref ? resolveMagic(m.ref) : undefined;
    const entry = found && atCircle(found, m.circle, v.c.rules.magicSystem(found.system));
    return { id: m.magic, label: `${m.magic} (${rankShort(v.c.rules, prep.pool.rank, m.circle)})`, ...(entry ? { card: { rules: v.c.rules, entry } } : {}) };
  });
}

// Use preparation i (as the cast chosen by holding it, else its default: the first it can be cast as), or prepare a
// spent one again (it keeps its slot).
export function usePrep(c: Character, i: number, castName?: string) {
  const prep = preparedOf(c.rules.getClass(c.classId));
  const p = prep ? entriesOf<Preparation>(c.data.resources, prep.pool.id)[i] : undefined;
  if (!p || !prep) return;
  if (p.spent) {
    p.spent = false;
    app.persist();
    app.notify(`Prepared: ${p.magic || p.tag || prep.pool.label.toLowerCase()}`);
    return;
  }
  const me = meOf(c);
  const casts = slotCasts(c.rules, prep.list, prep.pool, p, me);
  const cast = (castName ? casts.find((m) => m.magic === castName) : undefined) ?? casts[0];
  // The pool's "use" procedure (rules) rolls and says whether it is spent.
  const r = usePool(c.rules, c.name, prep.pool, { magic: cast?.magic ?? p.magic, ref: cast?.ref ?? p.ref, circle: cast?.circle ?? p.circle, tag: p.tag }, classLevel(c, prep.owner), me);
  if (r.spend) p.spent = true;
  app.persist();
  if (r.log) void app.record(r.log);
  else app.notify(`Used: ${cast?.magic || p.magic || prep.pool.label.toLowerCase()}`);
}
