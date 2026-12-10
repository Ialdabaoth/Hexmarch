<script lang="ts">
  // A class's counter and free pools (rules "resources", CHARACTER_MODEL 4.3): spell points, luck, at-will powers.
  // Names, sizes, costs and the event that refills them all come from the rules; slots pools are Magic.svelte's.
  import { app } from '../lib/app.svelte';
  import { atCircle, resolveMagic } from '../equipment/equipment';
  import { openChoose } from '../lib/hold.svelte';
  import { classLevel, equipment, meOf, type Character } from '../lib/character';
  import { costOf, counterMax, listEntries, poolEffect, rankShort, refreshPools, resourcesOf, setUsed, usedOf } from '../lib/resources';
  import { usePool } from '../lib/use';
  import type { BookEntry } from '../lib/sheet';
  import type { ResourcePool } from '../rules/rules';

  let { character: c }: { character: Character } = $props();

  let found = $derived(resourcesOf(c.rules.getClass(c.classId)));
  let pools = $derived((found?.res.pools ?? []).filter((p) => p.kind === 'counter' || p.kind === 'free'));
  let level = $derived(found ? classLevel(c, found.owner) : c.level);
  let gear = $derived(equipment(c));
  const effectOf = (p: ResourcePool) => poolEffect(found?.res, p.id, { armor: gear.worn, held: [gear.main, gear.off].filter((h) => !!h) });
  const maxOf = (p: ResourcePool) => counterMax(p, level, effectOf(p).penalty[0] ?? 0);
  const leftOf = (p: ResourcePool) => Math.max(0, maxOf(p) - usedOf(c.data.resources, p.id));
  const listOf = (p: ResourcePool) => found?.res.lists?.find((l) => l.id === p.from);
  const listLabel = (p: ResourcePool) => listOf(p)?.label ?? '';
  // The highest rank usable ("upto", a rules formula on the owning class's level), or no limit.
  const uptoOf = (p: ResourcePool) => (p.upto ? c.rules.formula(p.upto, { ...meOf(c), level }) : Infinity);
  // What a pool can use from its list, up to its rank limit.
  const usable = (p: ResourcePool): BookEntry[] => {
    const l = listOf(p);
    return l ? listEntries(c.rules, l, c.data).filter((e) => e.circle <= uptoOf(p)) : [];
  };

  async function spend(p: ResourcePool, n: number, what?: BookEntry) {
    const r = what ? usePool(c.rules, c.name, p, what, level, meOf(c)) : { spend: true };
    if (r.spend && p.kind === 'counter') setUsed(c.data.resources, p.id, usedOf(c.data.resources, p.id) + n);
    app.persist();
    if ('log' in r && r.log) await app.record(r.log);
    else if (p.kind === 'counter') app.notify(`${p.label}: ${what ? `${what.magic}, ` : ''}${leftOf(p)} left`);
  }
  // Use shows the entry's card first, so the player can read it (Heph 2026-12-10); tapping it uses it.
  function useCard(node: HTMLElement, p: ResourcePool, e: BookEntry) {
    const found = e.ref ? resolveMagic(e.ref) : undefined;
    const entry = found && atCircle(found, e.circle, c.rules.magicSystem(found.system));
    if (entry) openChoose(node, [{ id: e.magic, label: e.magic, card: { rules: c.rules, entry } }], () => void spend(p, 0, e));
    else void spend(p, 0, e);
  }
  function giveBack(p: ResourcePool) {
    setUsed(c.data.resources, p.id, usedOf(c.data.resources, p.id) - 1);
    app.persist();
  }
  function renew(p: ResourcePool) {
    const done = refreshPools(c.rules.getClass(c.classId), c.data.resources, p.refresh!);
    app.persist();
    if (done.length) app.notify(`${c.rules.events[p.refresh!] ?? p.refresh}: ${done.join(', ')} renewed`);
  }
</script>

{#each pools as p (p.id)}
  {@const blocked = effectOf(p).blockedBy}
  <div class="pool">
    <h3>{p.label}</h3>
    {#if p.kind === 'counter'}
      <p class="count"><strong>{leftOf(p)}</strong> <span class="muted">of {maxOf(p)} left</span></p>
      {#if blocked}<p class="small failure">You can't use {p.label.toLowerCase()} while using {blocked}.</p>{/if}
      <div class="row">
        <button onclick={() => spend(p, 1)} disabled={!!blocked || leftOf(p) < 1}>Use 1</button>
        <button class="ghost" onclick={() => giveBack(p)} disabled={!usedOf(c.data.resources, p.id)} title="Take back a use made by mistake">Undo</button>
        {#if p.refresh && usedOf(c.data.resources, p.id)}<button onclick={() => renew(p)}>{c.rules.events[p.refresh] ?? p.refresh}</button>{/if}
      </div>
      {#if p.from}
        {#each usable(p) as e}
          {@const cost = costOf(c.rules, p, e.circle)}
          <div class="entry">
            <span class="level">{rankShort(c.rules, p.rank, e.circle)}</span>
            <span class="named">{e.magic || 'Unnamed'}</span>
            <button onclick={() => spend(p, cost, e)} disabled={!!blocked || leftOf(p) < cost} title="Costs {cost}">Use ({cost})</button>
          </div>
        {/each}
      {/if}
    {:else}
      <p class="small muted">At will{p.from ? `: your ${listLabel(p).toLowerCase()}` : ''}{p.upto && uptoOf(p) !== Infinity ? `, up to ${rankShort(c.rules, p.rank, uptoOf(p))}` : ''}.</p>
      {#if p.from}
        {#each usable(p) as e}
          <div class="entry">
            <span class="level">{rankShort(c.rules, p.rank, e.circle)}</span><span class="named">{e.magic || 'Unnamed'}</span>
            <button onclick={(ev) => useCard(ev.currentTarget, p, e)} disabled={!!blocked}>Use</button>
          </div>
        {/each}
      {/if}
    {/if}
  </div>
{/each}

<style>
  h3 { margin: 0.5rem 0 0.25rem; }
  .count { margin: 0 0 0.35rem; font-size: 1.1rem; }
  .entry { display: grid; grid-template-columns: 7.6rem 1fr auto; gap: 0.3rem; margin: 0.35rem 0; align-items: center; }
  .entry button { padding: 0.3rem 0.6rem; }
  .level { font-size: 0.85rem; color: var(--muted); padding-left: 0.3rem; }
  .named { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
</style>
