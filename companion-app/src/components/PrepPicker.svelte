<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { classLevel, equipment, meOf, type Character } from '../lib/character';
  import { byCircle, checkPreparations, entriesOf, listEntries, offered, prepTags, poolEffect, preparedOf, rankName, rankShort } from '../lib/resources';
  import type { Preparation } from '../lib/sheet';
  import { resolveMagic } from '../equipment/equipment';

  // Fill an empty slot from the class's list: anything the slot's rank can hold.
  let { character: c, circle, onclose, inline = false }: { character: Character; circle: number; onclose: () => void; inline?: boolean } = $props();

  let prep = $derived(preparedOf(c.rules.getClass(c.classId))!);
  let pool = $derived(prep.pool);
  let gear = $derived(equipment(c));
  let effect = $derived(poolEffect(c.rules, prep.res, pool.id, meOf(c)));
  let label = $derived(rankName(c.rules, pool.rank, circle));

  function fits(n: number) {
    return checkPreparations(pool.table ?? [], classLevel(c, prep.owner), [...entriesOf<Preparation>(c.data.resources, pool.id), { circle: n }], effect.penalty, pool.holds).over.length === 0;
  }
  // A pool that prepares by tag (2E druid talismans) offers the tags at this slot's rank; otherwise the list's entries
  // (the whole catalog for a list known whole).
  type Pick = { ref?: string; tag?: string; magic: string; circle: number; i: string; choice?: string; label: string; ok: boolean };
  let choices: Pick[] = $derived(
    pool.prepares === 'tag'
      ? prepTags(c.rules, prep.list, pool).map((t, i) => ({ tag: t, magic: t, circle, i: String(i), ref: undefined, choice: undefined, label: t, ok: fits(circle) }))
      : byCircle(listEntries(c.rules, prep.list, c.data)).filter(({ entry }) => offered(c.rules, pool, meOf(c), entry)).flatMap(({ entry: b, i }): Pick[] => {
          const ok = (pool.holds === 'same' ? b.circle === circle : b.circle <= circle) && fits(b.circle);
          // An entry with choices (Elemental Ray's element) is prepared as one of them: one button each (Heph
          // 2026-12-11: "choosing the element should be part of the prepare click").
          const options = resolveMagic(b.ref)?.choices ?? [];
          return options.length
            ? options.map((o) => ({ ...b, tag: undefined, i: `${i}.${o.id}`, choice: o.id, label: `${b.magic}: ${o.name}${o.materia ? ` (${o.materia})` : ''}`, ok }))
            : [{ ...b, tag: undefined, i: String(i), choice: undefined, label: b.magic, ok }];
        })
  );

  function choose(entry: { ref?: string; tag?: string; magic: string; circle: number; choice?: string; label: string }) {
    entriesOf<Preparation>(c.data.resources, pool.id).push({ ...(entry.ref ? { ref: entry.ref } : {}), ...(entry.tag ? { tag: entry.tag } : {}), magic: entry.magic, circle: entry.circle, spent: false, ...(entry.choice ? { choice: entry.choice } : {}) });
    app.persist();
    app.notify(`Prepared: ${entry.label || pool.label.toLowerCase()}`);
    onclose();
  }

  function openMagic() {
    onclose();
    app.view = { name: 'sheet', id: c.id, section: 'magic' };
  }
</script>

<!-- inline: inside a module's quick popup (layout/quick-*.html), which brings its own frame. -->
<div class="scrim no-print" class:inline role="presentation" onclick={() => !inline && onclose()}>
  <div class="box" class:card={!inline} class:inline role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-label="Prepare" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <div class="small muted">{c.name} · {label} {pool.label.toLowerCase()}</div>
    <div class="list">
      {#each choices as b (b.i)}
        <button class="choice" disabled={!b.ok} onclick={() => choose(b)}>
          <span>{b.label || 'Unnamed'}</span><small>{rankShort(c.rules, pool.rank, b.circle)}</small>
        </button>
      {/each}
    </div>
    {#if !choices.length}<p class="small muted">Your {prep.list.label.toLowerCase()} is empty.</p>{/if}
    <div class="row">
      <button class="ghost grow" onclick={openMagic}>{prep.list.all ? 'Open' : 'Edit'} {prep.list.label.toLowerCase()}</button>
      <button class="primary grow" onclick={onclose}>Done</button>
    </div>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: grid; place-items: center; padding: 16px; }
  .box { width: min(360px, 100%); max-height: 85vh; overflow: auto; display: flex; flex-direction: column; gap: 0.75rem; }
  .scrim.inline { position: static; inset: auto; background: none; padding: 0; display: block; z-index: auto; }
  .box.inline { width: auto; max-height: none; }
  .list { display: flex; flex-direction: column; gap: 0.4rem; }
  .choice { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; text-align: left; min-height: 48px; }
  .choice small { color: var(--muted); }
  .choice:disabled { opacity: 0.45; }
</style>
