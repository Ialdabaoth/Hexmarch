<script lang="ts">
  import { tick } from 'svelte';
  import type { Ruleset } from '../rules/rules';
  import type { MagicEntry } from '../equipment/equipment';
  import { layoutFor, sizeStyle } from '../lib/layout/layouts';
  import { magicCardScope, magicIconSvg } from '../lib/layout/card-scope';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';

  // Index cards, one entry each (Heph 2026-12-08), at the layout's size with a back when it has one, on the ruleset's module art
  // (layout/card-magic.svg) with its values on top (card-magic.html). Text too long for its box is shrunk, down to
  // MIN of its size; past that the entry goes on over more cards ("Reincarnate (cont.)"), split between lines.
  // With onpick (a held slot's choices, Heph 2026-12-10 "can the popup have the spell cards?"): one front per entry in
  // a row, each a button that picks it; no backs, and long text only shrinks (no continuation cards).
  // stack: how many more cards lie under this one, drawn as card edges peeking out (Heph 2026-12-10), at most 5.
  let { rules, entries, onpick, stack = 0 }: { rules: Ruleset; entries: MagicEntry[]; onpick?: (e: MagicEntry, i: number) => void; stack?: number } = $props();
  const STEP = 5;
  let under = $derived(
    stack > 0
      ? // the top card's own edge first, so it doesn't run into the one under it
        ['0 0 0 1px #a8977a', ...Array.from({ length: Math.min(stack, 5) }, (_, k) => `${(k + 1) * STEP}px ${(k + 1) * STEP}px 0 -1px #fffdf8, ${(k + 1) * STEP}px ${(k + 1) * STEP}px 0 0 #a8977a`)].join(', ')
      : ''
  );
  let lay = $derived(layoutFor(rules.id));
  // The layout's magic card (layout.json cards.magic): its front surface, maybe a back, and their sizes.
  let card = $derived(lay?.cards.magic);
  let F = $derived(card?.front ?? ''), B = $derived(card?.back ?? '');
  let box: HTMLElement | undefined = $state();
  const MIN = 0.6;
  const slug = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  // The art is drawn inline (so layout.css can colour it per system, e.g. .sys-arcane { --card-ornament: … }), once per
  // card: its ids (clip paths) get the card's own prefix so one card's art never points into another's.
  const ownIds = (svg: string, pre: string) => svg.replace(/\bid="([^"]+)"/g, `id="${pre}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${pre}$1)`);

  // Where each entry's text goes on to another card: line numbers into its text split at "\n".
  let breaks = $state<Record<string, number[]>>({});
  $effect(() => { void entries; breaks = {}; });

  const linesOf = (e: MagicEntry) => (magicCardScope(e, rules).m as { text: string }).text.split('\n');
  interface Card { key: string; e: MagicEntry; scope: Record<string, unknown>; from: number; to: number; part: number }
  let cards = $derived(
    entries.flatMap((e): Card[] => {
      const lines = linesOf(e), at = [0, ...(breaks[e.id] ?? []), lines.length];
      return at.slice(0, -1).map((from, part) => {
        const base = magicCardScope(e, rules), m = base.m as Record<string, unknown>, to = at[part + 1];
        const text = lines.slice(from, to).join('\n').trim();
        return {
          key: `${e.id}#${part}`, e, from, to, part,
          scope: { m: { ...m, text, ...(part ? { name: `${e.name} (cont.)`, cantrip: '' } : {}), ...(to < lines.length ? { page: '' } : {}) } }
        };
      });
    })
  );

  // Shrinks each .fit box's text (and a one-line .fit-line or wrapping .fit-wrap one, such as a long name) a step at a
  // time until nothing overflows. A card whose text
  // still overflows at the smallest size gets a break: what doesn't fit moves to the next card.
  function fit(root: HTMLElement) {
    const more: Record<string, number[]> = {};
    for (const art of root.querySelectorAll<HTMLElement>('article[data-key]')) {
      for (const el of art.querySelectorAll<HTMLElement>('.fit, .fit-line, .fit-wrap')) {
        el.style.fontSize = '';
        const c = cards.find((x) => x.key === art.dataset.key);
        let size = parseFloat(getComputedStyle(el).fontSize);
        const min = size * MIN;
        // an entry over several cards prints all of them at the smallest size, so they match
        if (c && breaks[c.e.id]?.length && el.classList.contains('fit')) { size = min; el.style.fontSize = `${size}px`; }
        const over = () => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
        while (over() && size > min) {
          size *= 0.95;
          el.style.fontSize = `${size}px`;
        }
        if (!over() || !el.classList.contains('fit') || onpick) continue;
        if (!c || c.to - c.from < 2) continue;
        // the share of the lines that fit, by length, a little short so the next try fits
        const lines = linesOf(c.e).slice(c.from, c.to), total = lines.reduce((n, l) => n + l.length + 1, 0);
        const share = (el.clientHeight / el.scrollHeight) * 0.92 * total;
        let n = 0, cut = c.from + 1;
        for (let i = 0; i < lines.length - 1; i++) { n += lines[i].length + 1; if (n > share) break; cut = c.from + i + 1; }
        more[c.e.id] = [...(more[c.e.id] ?? breaks[c.e.id] ?? []), cut].sort((a, b) => a - b);
      }
    }
    if (Object.keys(more).length) breaks = { ...breaks, ...more };
  }
  $effect(() => {
    void cards;
    const root = box;
    if (!root) return;
    void tick().then(() => fit(root));
    // the card's size changes between screen and print, so fit again for each
    const again = () => fit(root);
    const ro = new ResizeObserver(again);
    ro.observe(root);
    window.addEventListener('beforeprint', again);
    window.addEventListener('afterprint', again);
    return () => { ro.disconnect(); window.removeEventListener('beforeprint', again); window.removeEventListener('afterprint', again); };
  });
</script>

<svelte:head>{#if lay?.css}{@html `<style data-layout="${lay.module}">${lay.css}</style>`}{/if}</svelte:head>

{#if lay && card && lay.surfaces[F] && lay.sizes[F]}
  <div class="cards" class:row={!!onpick} bind:this={box}>
    {#each cards as c, i (c.key)}
      {#snippet slot(cls: string)}{#if magicIconSvg(c.e, lay.modules, undefined, rules.magicSystem(c.e.system)?.iconTags)}<span class="{cls} icon-svg">{@html ownIds(magicIconSvg(c.e, lay.modules, undefined, rules.magicSystem(c.e.system)?.iconTags), `i${i}-`)}</span>{/if}{/snippet}
      {#snippet backSlot(cls: string)}{#if magicIconSvg(c.e, lay.modules, undefined, rules.magicSystem(c.e.system)?.iconTags)}<span class="{cls} icon-svg">{@html ownIds(magicIconSvg(c.e, lay.modules, undefined, rules.magicSystem(c.e.system)?.iconTags), `j${i}-`)}</span>{/if}{/snippet}
      {@const frame = { actions: {}, portrait: slot } satisfies LayoutFrame}
      {@const backFrame = { actions: {}, portrait: backSlot } satisfies LayoutFrame}
      {@const look = `sys-${slug(c.e.system)} ${(c.e.tags ?? []).map((t) => `tag-${slug(t)}`).join(' ')}`}
      <article class="entry-card {lay.scope}" class:pickable={!!onpick} data-key={c.key} style="{sizeStyle(lay, F) ?? ''}{under ? `; box-shadow: ${under}` : ''}">
        <div class="card-face {look}">
          {#if lay.artSvg[F]}<div class="card-art">{@html ownIds(lay.artSvg[F], `c${i}-`)}</div>
          {:else if lay.art[F]}<img class="card-art" src={lay.art[F]} alt="" />{/if}
          <div class="on-card"><LayoutNodes nodes={lay.surfaces[F]!} scope={c.scope} {frame} /></div>
        </div>
        {#if onpick}<button class="pick" aria-label={c.e.name} title="Tap to use {c.e.name}" onclick={() => onpick(c.e, i)}></button>{/if}
      </article>
      <!-- Its back, when the layout draws one (Heph 2026-12-08: the card's colours and its symbol, no text): printed
           as the next page, so a double-sided print puts it behind its front. -->
      {#if B && !onpick && (lay.surfaces[B] || lay.artSvg[B] || lay.art[B])}
        <article class="entry-card back {lay.scope}" aria-label="{c.e.name}, back" style={sizeStyle(lay, B) ?? sizeStyle(lay, F)}>
          <div class="card-face {look}">
            {#if lay.artSvg[B]}<div class="card-art">{@html ownIds(lay.artSvg[B], `b${i}-`)}</div>
            {:else if lay.art[B]}<img class="card-art" src={lay.art[B]} alt="" />{/if}
            {#if lay.surfaces[B]}<div class="on-card"><LayoutNodes nodes={lay.surfaces[B]} scope={c.scope} frame={backFrame} /></div>{/if}
          </div>
        </article>
      {/if}
    {/each}
  </div>
{:else}
  <p>This ruleset's module has no magic card layout (layout.json cards.magic, with its size).</p>
{/if}

<style>
  .cards { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: center; }
  /* The card's size is the layout's (layout.json sizes); values are placed by the layout in % of the card and sized
     in cqw (a hundredth of the card's printed width). */
  .entry-card { position: relative; width: 100%; max-width: var(--sheet-w); aspect-ratio: var(--sheet-ar); background: #fff; color: #231f20; container-type: inline-size; overflow: hidden; border-radius: 6px; box-shadow: 0 1px 4px rgb(0 0 0 / 0.25); }
  .card-face { position: absolute; inset: 0; }
  .card-art { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .entry-card :global(.icon-svg) { display: block; }
  .entry-card :global(.icon-svg svg) { display: block; width: 100%; height: 100%; }
  .card-art :global(svg) { display: block; width: 100%; height: 100%; }
  .on-card { position: absolute; inset: 0; }
  /* Cards to pick from: tap one. */
  .cards.row { flex-wrap: nowrap; padding: 0.5rem 1.5rem 2rem 1rem; }
  .row .entry-card { flex: none; width: min(70vw, 300px, 50vh); }
  .pick { position: absolute; inset: 0; width: 100%; height: 100%; background: transparent; border: 0; padding: 0; margin: 0; cursor: pointer; }
  @media print {
    .cards { display: block; }
    .entry-card { width: var(--sheet-w); max-width: none; height: var(--sheet-h); box-shadow: none; break-after: page; border-radius: 0; }
  }
</style>
