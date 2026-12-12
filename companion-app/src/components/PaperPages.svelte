<script lang="ts">
  import { papersOf, sizeStyle, type Layout } from '../lib/layout/layouts';
  import type { Scope } from '../lib/layout/values';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';

  // The paper editor (Heph 2026-12-12): the full editor drawn on the record sheet's art. The pages and what each box
  // does are the module's (layout/paper-N.html, on the art layout.json "art" names); the art is drawn inline in the
  // app's colours (--art-paper, --art-ink), so dark mode works too. Zoom doubles the page for a phone.
  let { lay, scope, frame }: { lay: Layout; scope: Scope; frame: LayoutFrame } = $props();
  let pages = $derived(papersOf(lay));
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

<div class="zoom row">
  <button class="ghost small" aria-pressed={zoom} title="Show the pages twice as big, to scroll around on a phone" onclick={() => setZoom(!zoom)}>{zoom ? 'Fit to screen' : 'Zoom in'}</button>
</div>
<div class="scroller">
  <div class="sheets {lay.scope}" class:zoom>
    {#each pages as p, i (p)}
      {@const svg = lay.artSvg[p]}
      <article class="paper" style={sizeStyle(lay, p)}>
        {#if svg}<div class="paper-art">{@html ownIds(svg, `p${i}-`)}</div>{:else if lay.art[p]}<img class="paper-art" src={lay.art[p]} alt="" />{/if}
        <div class="on-paper"><LayoutNodes nodes={lay.surfaces[p]!} {scope} {frame} /></div>
      </article>
    {/each}
  </div>
</div>

<style>
  .zoom.row { justify-content: flex-end; margin-bottom: 0.4rem; }
  .scroller { overflow-x: auto; margin: 0 -0.25rem; padding: 0 0.25rem; }
  .sheets { display: flex; flex-direction: column; gap: 1rem; width: 100%; }
  .sheets.zoom { width: 200%; }
  /* A page is the art at its aspect ratio; values sit on top in % of the page, sized in cqw (a hundredth of its width). */
  .paper {
    --art-paper: var(--card);
    --art-ink: var(--ink);
    position: relative; width: 100%; max-width: calc(var(--sheet-w) * 1.25); margin: 0 auto; aspect-ratio: var(--sheet-ar);
    background: var(--bg); color: var(--ink); container-type: inline-size; overflow: hidden;
    border: 1px solid var(--line); border-radius: 8px;
  }
  .sheets.zoom .paper { max-width: none; }
  .paper-art, .paper-art :global(svg) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  /* What the art leaves unpainted (SVG's default black) is ink too. */
  .paper-art :global(svg) { fill: var(--art-ink); }
  .on-paper { position: absolute; inset: 0; }
</style>
