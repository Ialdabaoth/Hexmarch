<script lang="ts">
  import { wikiForEntry } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import { openChoose } from '../lib/hold.svelte';
  import { classLevel, equipment, meOf, type Character } from '../lib/character';
  import { byCircle, slotCasts, holdersOf, catalogOf, checkPreparations, entriesOf, listEntries, listLimit, prepTags, poolEffect, preparedOf, rankName, rankOf, rankShort, rankValues, refreshPools } from '../lib/resources';
  import type { BookEntry, Preparation } from '../lib/sheet';
  import type { CarriedItem } from '../lib/gear';
  import { usePool } from '../lib/use';
  import { atCircle, magicLevel, magicLevels, resolveMagic } from '../equipment/equipment';

  let { character: c }: { character: Character } = $props();

  // The class's list (a spellbook) and the slots filled from it (CHARACTER_MODEL 4: all named by the rules).
  let prep = $derived(preparedOf(c.rules.getClass(c.classId))!);
  let list = $derived(prep.list);
  let pool = $derived(prep.pool);
  // What the sheet holds of them, by their ids.
  // A list known whole ("all": 2E priests and druids) is the catalog itself: nothing to learn or forget.
  let book = $derived(listEntries(c.rules, list, c.data));
  // A pool that prepares a tag and a rank instead of an entry (2E druid talismans: a materia and a circle).
  let byTag = $derived(pool.prepares === 'tag');
  // The carried books a list kept in items is written in.
  let holders = $derived(holdersOf(list, c.data.inventory.items));
  let tags = $derived(byTag ? prepTags(c.rules, list, pool) : []);
  let tagPick = $state('');
  let tagCircle = $state(1);
  // What each tag slot will cast when used, by its index.
  let casting = $state<Record<number, string>>({});
  let prepared = $derived(entriesOf<Preparation>(c.data.resources, pool.id));
  let ranks = $derived(rankValues(c.rules, pool.rank));
  let table = $derived(pool.table ?? []);
  // The level of the class the magic belongs to (a dual-classed fighter/wizard's wizard level).
  let mLevel = $derived(classLevel(c, prep.owner));
  // What this level may prepare, and which preparations don't fit it.
  let gear = $derived(equipment(c));
  let effect = $derived(poolEffect(prep.res, pool.id, { armor: gear.worn, held: [gear.main, gear.off].filter((h) => !!h) }));
  let limits = $derived(checkPreparations(table, mLevel, prepared, effect.penalty, pool.holds));
  // Some lists hold only so many at each level.
  let knownMax = $derived(listLimit(list, mLevel));
  let knownFull = $derived(knownMax != null && book.length >= knownMax);
  // A spent preparation is an empty slot, so only unspent ones take up room.
  function fits(circle: number) {
    const held = prepared.filter((p) => !p.spent);
    return checkPreparations(table, mLevel, [...held, { circle }], effect.penalty, pool.holds).over.length === 0;
  }
  let allowedText = $derived(
    limits.allowed.map((n, k) => (n ? `${circleName(k + 1)} ×${n}` : '')).filter(Boolean).join(', ')
  );
  let refreshLabel = $derived(pool.refresh ? c.rules.events[pool.refresh] : undefined);

  const circleName = (n: number) => rankShort(c.rules, pool.rank, n);
  let rankLabel = $derived(rankOf(c.rules, pool.rank).label ?? '');

  function save() {
    app.persist();
  }

  // What the equipment files offer this list, lowest rank first.
  let catalog = $derived(catalogOf(c.rules, list));
  let addRef = $state('');

  // Where a new entry goes: the book item it is written in, or the sheet's list.
  function target(holder?: CarriedItem): BookEntry[] {
    return holder ? (holder.entries ??= []) : book;
  }

  function addToBook(holder?: CarriedItem) {
    if (!addRef) return;
    const m = catalog.find((x) => x.ref === addRef);
    target(holder).push(m ? { ref: m.ref, magic: m.name, circle: m.levels[0] } : { magic: '', circle: 1 });
    addRef = '';
    save();
  }

  const fixedLevel = (ref: string | undefined) => {
    const m = resolveMagic(ref);
    return m ? magicLevel(m, c.rules.magicSystem(m.system)) : undefined;
  };
  const levelsOf = (ref: string | undefined) => {
    const m = resolveMagic(ref);
    return m ? magicLevels(m, c.rules.magicSystem(m.system)) : ranks;
  };
  const about = (ref: string | undefined) => resolveMagic(ref);

  // An entry with choices (Elemental Ray's element) asks which as part of the prepare tap (Heph 2026-12-11).
  function prepareFrom(node: HTMLElement, entry: BookEntry) {
    const options = resolveMagic(entry.ref)?.choices ?? [];
    if (!options.length) return prepare(entry);
    openChoose(node, options.map((o) => ({ id: o.id, label: `${o.name}${o.materia ? ` (${o.materia})` : ''}` })), (id) => prepare(entry, id));
  }

  function prepare(entry?: { ref?: string; magic: string; circle: number }, choice?: string) {
    prepared.push({ ...(entry?.ref ? { ref: entry.ref } : {}), magic: entry?.magic ?? '', circle: entry?.circle ?? 1, spent: false, ...(choice ? { choice } : {}) });
    // The new one goes into an emptied slot: clear spent ones until everything fits.
    const spent = () => prepared.map((p, i) => ({ p, i })).filter(({ p }) => p.spent).sort((a, b) => a.p.circle - b.p.circle);
    while (checkPreparations(table, mLevel, prepared, effect.penalty, pool.holds).over.length && spent().length) {
      prepared.splice(spent()[0].i, 1);
    }
    save();
  }

  // Prepare a tag slot: the tag and the rank picked above the list.
  function prepareTag() {
    if (!tagPick) return;
    prepare({ magic: tagPick, circle: tagCircle });
    const last = prepared[prepared.length - 1];
    if (last && !last.ref) last.tag = tagPick;
    save();
  }

  // Use a preparation: the pool's "use" procedure (rules) runs and logs its rolls, and says whether it is spent.
  // Tapping a spent one makes it ready again.
  async function use(i: number, picked?: string) {
    const p = prepared[i];
    if (!p) return;
    if (p.spent) { p.spent = false; save(); return; }
    const options = castOptions(p);
    const castName = picked ?? (p.tag ? (casting[i] || options[0]?.magic) : casting[i] && casting[i] !== p.magic ? casting[i] : '');
    const cast = castName ? options.find((m) => m.magic === castName) : undefined;
    const r = usePool(c.rules, c.name, pool, { magic: cast?.magic ?? p.magic, ref: cast?.ref ?? p.ref, circle: cast?.circle ?? p.circle, tag: p.tag }, mLevel, meOf(c));
    if (r.spend) p.spent = true;
    save();
    if (r.log) await app.record(r.log);
    else app.notify(`${pool.label} used: ${p.magic || 'unnamed'}${castName ? ` (${castName})` : ''}`);
  }

  // Use opens the cards of what the slot can be cast as, the one picked in its dropdown first, so the player can read
  // it (Heph 2026-12-10); tapping a card uses the slot as that. Without cards (no entries), Use uses it straight away.
  function useCard(node: HTMLElement, i: number) {
    const p = prepared[i];
    if (!p) return;
    const options = p.spent ? [] : castOptions(p);
    const first = casting[i] || options[0]?.magic;
    const ordered = [...options.filter((m) => m.magic === first), ...options.filter((m) => m.magic !== first)];
    const choices = ordered.flatMap((m) => { const found = m.ref ? resolveMagic(m.ref) : undefined; const entry = found && atCircle(found, m.circle, c.rules.magicSystem(found.system)); return entry ? [{ id: m.magic, label: m.magic, card: { rules: c.rules, entry } }] : []; });
    if (choices.length && choices.length === ordered.length) openChoose(node, choices, (id) => void use(i, id));
    else void use(i);
  }

  // What a slot can be cast as, the first being the default (the pool's "casts" formula; slotCasts).
  const castOptions = (p: Preparation): BookEntry[] => slotCasts(c.rules, list, pool, p, meOf(c));

  // The pool's refresh event (E9: rest): every pool it brings back is made again.
  function renew() {
    const done = refreshPools(c.rules.getClass(c.classId), c.data.resources, pool.refresh!);
    save();
    if (done.length) app.notify(`${refreshLabel}: ${done.join(', ')} renewed`);
  }
</script>

{#if pool.about}<p class="small muted">{pool.about}</p>{/if}

<h3>{pool.label}s</h3>
<p class="small muted">Level {mLevel}: {allowedText || 'none'}{effect.lessened ? ` (fewer while wearing ${gear.worn?.name ?? 'armor'})` : ''}.{pool.holds !== 'same' ? ' Lower ones can go in higher slots.' : ''}</p>
{#if effect.blockedBy}<p class="small failure">You can't use your {pool.label.toLowerCase()}s while using {effect.blockedBy}.</p>{/if}
{#each byCircle(prepared) as { entry: p, i } (p)}
  <div class="prep" class:spent={p.spent} class:over={limits.over.includes(i)}>
    {#if fixedLevel(p.ref) || p.tag}
      <span class="level">{circleName(p.circle)}</span>
    {:else}
      <select bind:value={p.circle} onchange={save} aria-label={rankLabel}>
        {#each levelsOf(p.ref).filter((n) => n <= limits.maxCircle || n === p.circle) as n}<option value={n}>{circleName(n)}</option>{/each}
      </select>
    {/if}
    {#if p.tag}
      <!-- A tag slot casts any entry of its tag up to its rank: pick which when using it. -->
      <select bind:value={casting[i]} aria-label="{p.tag}: what to cast" title="Any {p.tag} entry up to {circleName(p.circle)}">
        {#each castOptions(p) as m}<option value={m.magic}>{p.tag}: {m.magic} ({circleName(m.circle)})</option>{/each}
      </select>
    {:else if castOptions(p).length > 1}
      <!-- The slot can be spent on other entries too: pick which when using it. -->
      <select bind:value={casting[i]} aria-label="{p.magic}: what to use it for">
        {#each castOptions(p) as m}<option value={m.magic}>{m.magic} ({circleName(m.circle)})</option>{/each}
      </select>
    {:else if p.ref && about(p.ref)?.choices?.length}
      <!-- Prepared as one of its choices; picking another prepares it again that way. -->
      <select bind:value={p.choice} onchange={save} aria-label="{p.magic}: prepared as" disabled={p.spent}>
        {#each about(p.ref)?.choices ?? [] as o}<option value={o.id}>{p.magic}: {o.name}{o.materia ? ` (${o.materia})` : ''}</option>{/each}
      </select>
    {:else if p.ref}
      <span class="named">{p.magic}</span>
    {:else}
      <input bind:value={p.magic} onchange={save} placeholder="What it holds" aria-label="Prepared magic" />
    {/if}
    <button onclick={(e) => useCard(e.currentTarget, i)} disabled={!p.spent && !!effect.blockedBy}>{p.spent ? 'Spent' : 'Use'}</button>
    <button class="ghost" aria-label="Remove" onclick={() => { prepared.splice(i, 1); save(); }}>✕</button>
  </div>
{/each}
{#if limits.over.length}
  <p class="small failure">Over the level {mLevel} limit: {limits.over.length} {pool.label.toLowerCase()}{limits.over.length === 1 ? '' : 's'} marked in red won't fit.</p>
{/if}
<div class="row">
  {#if byTag}
    <select bind:value={tagPick} aria-label="What to prepare"><option value="">Prepare a {pool.label.toLowerCase()}…</option>{#each tags as t}<option value={t}>{t}</option>{/each}</select>
    <select bind:value={tagCircle} aria-label={rankLabel}>{#each ranks.filter((n) => n <= limits.maxCircle) as n}<option value={n}>{circleName(n)}</option>{/each}</select>
    <button onclick={prepareTag} disabled={!tagPick || !fits(tagCircle)}>Prepare</button>
  {:else}
    <button class="ghost" onclick={() => prepare()} disabled={!fits(1)}>+ Add {pool.label.toLowerCase()}</button>
  {/if}
  {#if refreshLabel && prepared.some((p) => p.spent)}<button onclick={renew}>{refreshLabel}</button>{/if}
</div>

{#snippet bookPanel(title: string, entries: BookEntry[], holder?: CarriedItem)}
<details open={entries.length > 0 && !list.all}>
  <summary><strong>{title}</strong> <span class="small muted" class:failure={knownMax != null && entries.length > knownMax}>({entries.length}{knownMax != null ? ` of ${knownMax}` : ''})</span></summary>
  {#if knownMax != null && entries.length > knownMax}
    <p class="small failure">Level {mLevel} can know {knownMax}; forget one to learn another.</p>
  {/if}
  {#each byCircle(entries) as { entry: b, i } (b)}
    <div class="prep">
      {#if fixedLevel(b.ref) || list.all}
        <span class="level">{circleName(b.circle)}</span>
      {:else}
        <select bind:value={b.circle} onchange={save} aria-label={rankLabel}>
          {#each levelsOf(b.ref) as n}<option value={n}>{circleName(n)}</option>{/each}
        </select>
      {/if}
      {#if b.ref}
        <span class="named">{b.magic}</span>
      {:else}
        <input bind:value={b.magic} onchange={save} placeholder="Name" aria-label="Book entry" />
      {/if}
      {#if !byTag}<button onclick={(e) => prepareFrom(e.currentTarget, b)} disabled={!fits(b.circle)}>Prepare</button>{/if}
      {#if !list.all}<button class="ghost" aria-label="Remove" onclick={() => { entries.splice(i, 1); save(); }}>✕</button>{/if}
    </div>
    {#if about(b.ref)}{@const m = about(b.ref)!}<p class="small muted about">{m.tags?.length ? `${m.tags.join(' ')} · ` : ''}<PageRef page={m.page} href={wikiForEntry(b.ref!)} />. {m.summary ?? ''}</p>{/if}
  {/each}
  {#if list.all}
    <!-- Known whole: nothing to learn or forget. -->
  {:else if catalog.length}
    <select bind:value={addRef} onchange={() => addToBook(holder)} disabled={knownFull} aria-label="Add to {list.label.toLowerCase()}">
      <option value="">+ Add to {list.label.toLowerCase()}…</option>
      {#each ranks as n}
        {#if catalog.some((m) => m.levels[0] === n)}
          <optgroup label={rankName(c.rules, list.rank, n)}>
            {#each catalog.filter((m) => m.levels[0] === n) as m}<option value={m.ref}>{m.name}{m.tags?.length ? ` (${m.tags.join(' ')})` : ''}</option>{/each}
          </optgroup>
        {/if}
      {/each}
      <option value="custom">Something else…</option>
    </select>
  {:else}
    <button class="ghost" disabled={knownFull} onclick={() => { target(holder).push({ magic: '', circle: 1 }); save(); }}>+ Add to {list.label.toLowerCase()}</button>
  {/if}
  {#if knownFull && knownMax === entries.length}<span class="small muted">Full for level {mLevel}: forget one to learn another.</span>{/if}
</details>
{/snippet}

{#if list.in === 'item'}
  <!-- Kept in books you carry: each book shows what is written in it. -->
  {#each holders as h (h.id)}{@render bookPanel(h.name, h.entries ?? [], h)}{:else}<p class="small muted">You carry no {list.label.toLowerCase()}: add one to your gear to write in it.</p>{/each}
{:else}
  {@render bookPanel(list.label, book)}
{/if}

<style>
  h3 { margin-top: 0.5rem; }
  .prep {
    display: grid;
    grid-template-columns: 7.6rem 1fr auto auto;
    gap: 0.3rem;
    margin-bottom: 0.35rem;
  }
  .prep select, .prep input { min-width: 0; }
  .prep button { padding: 0.3rem 0.6rem; }
  .level, .named { align-self: center; }
  .level { font-size: 0.85rem; color: var(--muted); padding-left: 0.3rem; }
  .named { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
  .about { margin: -0.15rem 0 0.5rem; }
  .spent input, .spent select, .spent .named, .spent .level { opacity: 0.5; text-decoration: line-through; }
  .over select, .over input { border-color: var(--bad); color: var(--bad); }
  details { margin-top: 0.75rem; }
  summary { cursor: pointer; min-height: 32px; }
</style>
