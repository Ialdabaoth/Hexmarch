<script lang="ts">
  import type { SheetView } from '../lib/render';
  import { app } from '../lib/app.svelte';
  import { layoutFor, pagesOf, sizeStyle } from '../lib/layout/layouts';
  import { sheetScope } from '../lib/layout/sheet-scope';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';

  // Full letter-size pages. The Companion owns the pages; what goes on them comes from the ruleset's module
  // layout (SHEET_LAYOUT.md: page-1, page-2, page-3). A page with art (layout/page-N.svg) shows it full size
  // with the values placed on top; a page after the first prints only when it shows something.
  // A printout: no rolls, no editors.
  let { view: v }: { view: SheetView } = $props();
  let lay = $derived(layoutFor(v.c.rules.id));
  let scope = $derived(sheetScope(v, { live: false, edit: false }));
  let portrait = $derived(app.portraitSrc(v.c.data.portrait));
  let frame: LayoutFrame = $derived({ actions: {}, portrait: portraitSlot });
  let pages = $derived(pagesOf(lay));
</script>

{#snippet portraitSlot(cls: string)}
  {#if portrait}<img class={cls} src={portrait} alt="" />{/if}
{/snippet}

<svelte:head>{#if lay?.css}{@html `<style data-layout="${lay.module}">${lay.css}</style>`}{/if}</svelte:head>

{#if lay && pages.length}
  {#each pages as p, i (p)}
    {@const art = lay.art[p]}
    <article class="page {lay.scope}" class:art={!!art} class:extra={i > 0} style={sizeStyle(lay, p)}>
      {#if art}<img class="page-art" src={art} alt="" />{/if}
      <div class="on-page"><LayoutNodes nodes={lay.surfaces[p]!} {scope} {frame} /></div>
    </article>
  {/each}
{:else}
  <p>This ruleset's module has no page layout.</p>
{/if}

<style>
  /* A page with art is the page itself, at the size the layout gives it (layout.json sizes), values placed by the
     layout in % of the page and sized in cqw (1cqw = a hundredth of the page's printed width). */
  .page.art { position: relative; width: 100%; max-width: var(--sheet-w); aspect-ratio: var(--sheet-ar); margin: 0 auto 1rem; background: #fff; color: #1d1712; container-type: inline-size; overflow: hidden; box-shadow: 0 1px 4px rgb(0 0 0 / 0.25); }
  .page-art { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .page.art .on-page { position: absolute; inset: 0; }
  .page.extra:not(.art) { margin-top: 1rem; }
  /* A later page with nothing on it (no overflow) isn't shown or printed. */
  .page.extra:not(:has(.on-page *)) { display: none; }
  @media print {
    .page.art { width: var(--sheet-w); max-width: none; height: var(--sheet-h); margin: 0; box-shadow: none; break-after: page; }
    .page.extra:not(.art) { break-before: page; padding: 0.5in; }
  }
</style>
