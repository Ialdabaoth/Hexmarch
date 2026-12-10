<script lang="ts">
  import { layoutMods, layoutRoll } from '../lib/layout/roll';
  import type { RollRequest, SheetView } from '../lib/render';
  import { app } from '../lib/app.svelte';
  import type { RollMod } from '../lib/roll-mods';
  import { layoutFor, sizeStyle } from '../lib/layout/layouts';
  import { sheetScope } from '../lib/layout/sheet-scope';
  import type { Check } from '../lib/layout/parse';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';
  import { entriesOf, rankShort, slotCasts } from '../lib/resources';
  import { meOf } from '../lib/character';
  import type { Preparation } from '../lib/sheet';
  import type { Choice } from '../lib/hold.svelte';
  import { atCircle, resolveMagic } from '../equipment/equipment';

  // The index card's two faces. The Companion owns the card (its size, swiping, print); what goes on
  // each face comes from the ruleset's module layout (SHEET_LAYOUT.md: card-front and card-back).
  // With onroll, values on the card are buttons that roll; without it the card is print-only.
  // layout "carousel" shows the faces side by side for swiping; "stack" is for print.
  let {
    view: v,
    onroll,
    layout = 'stack',
    onpage,
    onportraitfile,
    ongo,
    onprep
  }: {
    view: SheetView;
    onroll?: (r: RollRequest) => void;
    layout?: 'stack' | 'carousel';
    onpage?: (i: number) => void;
    // With this, the portrait is a photo picker and gets the chosen file.
    onportraitfile?: (file: File) => void;
    // A deep link on the card (hexmarch-go): the screen sheet at a panel or spot, or first the module's quick popup.
    ongo?: (to: string, quick: string | undefined, value: unknown) => void;
    // Tapping a preparation calls this: use it (as the cast chosen by holding, else its default), or prepare it
    // again once spent.
    onprep?: (index: number, cast?: string) => void;
  } = $props();
  let portrait = $derived(app.portraitSrc(v.c.data.portrait));
  let lay = $derived(layoutFor(v.c.rules.id));
  let scope = $derived(sheetScope(v, { live: v.live, edit: !!onprep }));

  let scroller = $state<HTMLDivElement>();

  export function showPage(i: number) {
    scroller?.scrollTo({ left: i * scroller.clientWidth, behavior: 'smooth' });
  }

  function onscroll() {
    if (scroller && onpage) onpage(Math.round(scroller.scrollLeft / scroller.clientWidth));
  }

  // A roll button on the layout names a check and a value; the card turns it into a roll.
  function roll(check: Check, value: unknown, o: { label?: string; min?: number; mod?: RollMod }) {
    const r = onroll && layoutRoll(v, check, value, o);
    if (r) onroll!(r);
  }

  function prepCasts(i: number): Choice[] {
    const prep = v.prep;
    const p = prep ? entriesOf<Preparation>(v.c.data.resources, prep.pool.id)[i] : undefined;
    if (!prep || !p || p.spent) return [];
    return slotCasts(v.c.rules, prep.list, prep.pool, p, meOf(v.c)).map((m) => {
      const found = m.ref ? resolveMagic(m.ref) : undefined;
      const entry = found && atCircle(found, m.circle, v.c.rules.magicSystem(found.system));
      return { id: m.magic, label: `${m.magic} (${rankShort(v.c.rules, prep.pool.rank, m.circle)})`, ...(entry ? { card: { rules: v.c.rules, entry } } : {}) };
    });
  }

  let frame: LayoutFrame = $derived({
    roll: onroll ? roll : undefined,
    modifiers: (check) => layoutMods(v.c.rules, check),
    actions: { prep: onprep && ((i, cast) => onprep(Number(i), cast)) },
    // Holding a preparation offers what it can be cast as (the pool's "casts"; nothing once spent).
    choices: { prep: (i) => prepCasts(Number(i)) },
    go: ongo,
    portrait: portraitSlot
  });
</script>

{#snippet portraitSlot(cls: string)}
  {#if onportraitfile}
    <!-- A real file input under the finger: iOS won't always open a picker from a script. -->
    <label class="{cls}{portrait ? '' : ' empty'}">
      {#if portrait}<img src={portrait} alt="" />{:else}+{/if}
      <input class="pick" type="file" accept="image/*" aria-label={portrait ? 'Change portrait' : 'Add portrait'}
        onchange={(e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          if (file) onportraitfile(file);
          input.value = '';
        }} />
    </label>
  {:else if portrait}<img class={cls} src={portrait} alt="" />{/if}
{/snippet}

<svelte:head>{#if lay?.css}{@html `<style data-layout="${lay.module}">${lay.css}</style>`}{/if}</svelte:head>

<div class="cards layout-{layout}" bind:this={scroller} {onscroll}>
  {#each [['card-front', 'Front'], ['card-back', 'Back']] as const as [surface, label] (surface)}
    <section class="pc {lay?.scope ?? ''}" aria-label={label} style={sizeStyle(lay, surface)}>
      {#if lay?.surfaces[surface]}
        <LayoutNodes nodes={lay.surfaces[surface]} {scope} {frame} />
      {:else}
        <p class="missing">This ruleset's module has no {label.toLowerCase()} for the card.</p>
      {/if}
    </section>
  {/each}
</div>

<style>
  .cards { display: grid; gap: 16px; }
  .cards.layout-carousel {
    display: flex;
    gap: 0;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
  }
  .cards.layout-carousel::-webkit-scrollbar { display: none; }
  .cards.layout-carousel .pc { flex: 0 0 100%; scroll-snap-align: start; }
  /* The on-screen card is a control panel, not text: no selection on long-press. */
  .cards.layout-carousel { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  /* Roll and action buttons on a layout look like the card, not like buttons. */
  .pc :global(.tap) {
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    -webkit-tap-highlight-color: rgb(138 46 31 / 0.15);
  }
  .pc :global(.tap:disabled) { cursor: default; }
  .pc :global(.tap:not(:disabled):active) { background: rgb(138 46 31 / 0.12); }
  .pc {
    container-type: inline-size;
    width: 100%;
    aspect-ratio: var(--sheet-ar);
    background: #fffdf8;
    color: #1d1712;
    border: 1px solid #c9b896;
    border-radius: 6px;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.12);
    overflow: hidden;
    position: relative;
  }
  .pick { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; font-size: 0; }
  .missing { padding: 1rem; color: #7a6a55; }

  @media print {
    .cards { display: block; }
    .pc {
      width: var(--sheet-w);
      /* A hair under the page height so rounding never spills onto an extra page. */
      height: calc(var(--sheet-h) - 2px);
      break-inside: avoid;
      aspect-ratio: auto;
      border: 0;
      border-radius: 0;
      box-shadow: none;
      background: #fff;
      break-after: page;
    }
    .pc:last-child { break-after: auto; }
  }
</style>
