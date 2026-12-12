<script lang="ts">
  import { papersOf, sizeStyle, type Layout } from '../lib/layout/layouts';
  import type { Scope } from '../lib/layout/values';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';

  // The paper editor (Heph 2026-12-12): the full editor drawn on the record sheet's art. The pages and what each box
  // does are the module's (layout/paper-N.html, on the art layout.json "art" names); the art is drawn inline in the
  // app's colours (--art-paper, --art-ink), so dark mode works too. Zoom doubles the page for a phone.
  // side: the page shown (bindable, so a pager outside, like the card's Front / Back, can turn it); pager: show our own.
  let { lay, scope, frame, side = $bindable(0), pager = true }: { lay: Layout; scope: Scope; frame: LayoutFrame; side?: number; pager?: boolean } = $props();
  let pages = $derived(papersOf(lay));
  // One side at a time, turned with Front / Back buttons like the card (Heph 2026-12-12); more than two are numbered.
  const label = (i: number) => (pages.length === 2 ? (i ? 'Back' : 'Front') : `Page ${i + 1}`);
  // Each page's art keeps its own ids (two pages may share names).
  const ownIds = (svg: string, pre: string) =>
    svg.replace(/\bid="([^"]+)"/g, `id="${pre}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${pre}$1)`).replace(/href="#([^"]+)"/g, `href="#${pre}$1"`);

  const ZOOM_KEY = 'hexmarch-paper-zoom';
  let zoom = $state((() => {
    try {
      return localStorage.getItem(ZOOM_KEY) === '2';
    } catch {
      return false;
    }
  })());
  function setZoom(on: boolean) {
    zoom = on;
    try {
      localStorage.setItem(ZOOM_KEY, on ? '2' : '1');
    } catch {
      // storage blocked: zoom still works, just not remembered
    }
  }
</script>

<!-- The module's own stylesheet (layout.css, scoped to its layout), wherever the paper is shown. -->
<svelte:head>{#if lay.css}{@html `<style data-layout="${lay.module}">${lay.css}</style>`}{/if}</svelte:head>

<div class="pager">
  {#if pager && pages.length > 1}
    {#each pages as p, i (p)}
      <button class:on={side === i} aria-pressed={side === i} onclick={() => (side = i)}>{label(i)}</button>
    {/each}
  {/if}
  <button class="ghost small zoom-btn" aria-pressed={zoom} title="Show the pages twice as big, to scroll around on a phone" onclick={() => setZoom(!zoom)}>{zoom ? 'Fit to screen' : 'Zoom in'}</button>
</div>
<div class="scroller">
  <div class="sheets {lay.scope}" class:zoom>
    {#each pages as p, i (p)}
      {@const svg = lay.artSvg[p]}
      <article class="paper" style={sizeStyle(lay, p)} hidden={i !== Math.min(side, pages.length - 1)}>
        {#if svg}<div class="paper-art">{@html ownIds(svg, `p${i}-`)}</div>{:else if lay.art[p]}<img class="paper-art" src={lay.art[p]} alt="" />{/if}
        <div class="on-paper"><LayoutNodes nodes={lay.surfaces[p]!} {scope} {frame} /></div>
      </article>
    {/each}
  </div>
</div>

<style>
  .scroller { overflow-x: auto; margin: 0 -0.25rem; padding: 0 0.25rem; }
  .sheets { display: flex; flex-direction: column; gap: 1rem; width: 100%; }
  .sheets.zoom { width: 200%; }
  /* A page is the art at its aspect ratio; values sit on top in % of the page, sized in cqw (a hundredth of its width). */
  /* Light: the page in the panel colour and its boxes in the card's own paper colour (Heph 2026-12-12: two shades
     lighter). Dark: the page in the app background and boxes in the panel colour, so light ink stays readable. */
  .paper {
    --art-page: var(--card);
    --art-paper: #fffdf8;
    --art-ink: var(--ink);
    position: relative; width: 100%; max-width: calc(var(--sheet-w) * 1.25); margin: 0 auto; aspect-ratio: var(--sheet-ar);
    background: var(--art-page); color: var(--ink); container-type: inline-size; overflow: hidden;
    border: 1px solid var(--line); border-radius: 8px;
  }
  .sheets.zoom .paper { max-width: none; }
  @media (prefers-color-scheme: dark) {
    .paper { --art-page: var(--bg); --art-paper: var(--card); }
  }
  .paper-art, .paper-art :global(svg) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  /* What the art leaves unpainted (SVG's default black) is ink too. */
  .paper-art :global(svg) { fill: var(--art-ink); }
  .on-paper { position: absolute; inset: 0; }
  .paper[hidden] { display: none; }
  .pager { position: relative; display: flex; justify-content: center; gap: 0.5rem; margin-bottom: 0.6rem; min-height: 32px; }
  .pager .zoom-btn { position: absolute; right: 0; top: 0; }
  .pager button { min-height: 32px; padding: 0.2rem 0.9rem; border-radius: 999px; font-size: 0.85rem; }
  .pager button.on { background: var(--ink); color: var(--bg); border-color: var(--ink); }
</style>
