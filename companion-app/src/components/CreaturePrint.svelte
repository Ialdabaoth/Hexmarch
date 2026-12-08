<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { BESTIARY } from '../bestiary/bestiary';
  import { settingsRules } from '../rules/rules';
  import { layoutFor } from '../lib/layout/layouts';
  import { creatureScope, isHuge, levelLabel, type PrintMonster } from '../lib/layout/creature-scope';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';

  // A bestiary creature printed (Heph 2026-12-08): an index card like a player's, its front the same layout as a
  // character's and its back the book's text. Huge creatures print the whole entry on a letter page instead, until
  // Heph's page design for them arrives.
  let { refs }: { refs: string[] } = $props();
  let rules = $derived(settingsRules(app.settings.rules));
  let lay = $derived(layoutFor(rules.id));
  let monsters = $derived(refs.map((r) => BESTIARY.get(r) as PrintMonster | undefined).filter((m): m is PrintMonster => !!m));
  let cards = $derived(monsters.filter((m) => !isHuge(m)));
  let pages = $derived(monsters.filter(isHuge));
  const frame: LayoutFrame = { actions: {} };
  const MIN = 0.5;
  let box: HTMLElement | undefined = $state();

  // The back's text shrinks until it fits the card, down to MIN of its size.
  function fit(root: HTMLElement) {
    for (const el of root.querySelectorAll<HTMLElement>('.fit')) {
      el.style.fontSize = '';
      let size = parseFloat(getComputedStyle(el).fontSize);
      const min = size * MIN;
      while (el.scrollHeight > el.clientHeight + 1 && size > min) {
        size *= 0.95;
        el.style.fontSize = `${size}px`;
      }
    }
  }
  $effect(() => {
    void cards;
    const root = box;
    if (!root) return;
    void tick().then(() => fit(root));
    const again = () => fit(root);
    const ro = new ResizeObserver(again);
    ro.observe(root);
    window.addEventListener('beforeprint', again);
    window.addEventListener('afterprint', again);
    return () => { ro.disconnect(); window.removeEventListener('beforeprint', again); window.removeEventListener('afterprint', again); };
  });

  function savePdf() {
    const before = document.title;
    document.title = monsters.length === 1 ? `${monsters[0].name} - ${pages.length ? 'page' : 'card'}` : `${rules.name} - creatures`;
    window.print();
    document.title = before;
  }
  const saveLine = (m: PrintMonster) =>
    m.saves ? Object.entries(m.saves).map(([k, v]) => `${k[0].toUpperCase()}${k.slice(1)} ${v}+`).join(', ') : '';
  const adjLine = (m: PrintMonster) =>
    m.adjustments ? Object.entries(m.adjustments).map(([k, v]) => `${k[0].toUpperCase()}${k.slice(1)} ${(v ?? 0) >= 0 ? '+' : ''}${v}`).join(' ') : '';
</script>

<svelte:head>
  {#if lay?.css}{@html `<style data-layout="${lay.module}">${lay.css}</style>`}{/if}
  {@html `<style>@page { size: ${pages.length && !cards.length ? 'letter' : '5in 3in'}; margin: ${pages.length && !cards.length ? '0.6in' : '0'}; }</style>`}
</svelte:head>

<div class="no-print toolbar">
  <div class="row">
    <button class="ghost" onclick={() => (app.view = { name: 'rules' })}>‹ Rules</button>
    <div class="grow"></div>
    <button class="primary" onclick={savePdf} disabled={!monsters.length}>Save as PDF</button>
  </div>
  <p class="small muted">
    {#if cards.length}A 5×3 index card per creature, front and back.{/if}
    {#if pages.length}Huge creatures print their whole entry on a letter page.{/if}
    In the print dialog, choose "Save as PDF" (on iPhone, pinch out on the preview, then Share).
  </p>
</div>

<div bind:this={box}>
  {#each cards as m (m.ref)}
    {@const scope = creatureScope(m)}
    {#each [['card-front', 'Front'], ['creature-back', 'Back']] as const as [surface, label] (surface)}
      <section class="pc {lay?.scope ?? ''}" aria-label="{m.name}, {label.toLowerCase()}">
        {#if lay?.surfaces[surface]}<LayoutNodes nodes={lay.surfaces[surface]} {scope} {frame} />
        {:else}<p class="missing">This ruleset's module has no {label.toLowerCase()} for a creature card.</p>{/if}
      </section>
    {/each}
  {/each}

  {#each pages as m (m.ref)}
    <article class="page">
      <h1>{m.name}</h1>
      <p class="sub">{[levelLabel(m), m.size, m.kind].filter(Boolean).join(' · ')}{m.page ? ` · Bestiary p. ${m.page}` : ''}</p>
      <dl>
        <dt>Movement</dt><dd>{m.movement}</dd>
        <dt>Armor</dt><dd>{m.armor}</dd>
        <dt>HP</dt><dd>{m.hp}</dd>
        {#if m.attack !== undefined}<dt>Attack</dt><dd>{m.attack}+</dd>{/if}
        <dt>Attacks</dt><dd>{m.attacks}</dd>
        {#if m.adjustments}<dt>Ability</dt><dd>{adjLine(m)}</dd>{/if}
        {#if m.saves}<dt>Saves</dt><dd>{saveLine(m)}</dd>{/if}
        {#if m.skills?.list?.length}<dt>Skills</dt><dd>{m.skills.list.join(', ')} {m.skills.threshold}+</dd>{/if}
        {#if m.behavior}<dt>Behavior</dt><dd>{m.behavior}</dd>{/if}
        {#if m.abilities}<dt>Abilities</dt><dd>{m.abilities}</dd>{/if}
        {#if m.feat}<dt>Feats</dt><dd>{m.feat}</dd>{/if}
      </dl>
      <p class="text">{m.text ?? m.summary}</p>
    </article>
  {/each}
</div>

<style>
  .toolbar { margin-bottom: 1rem; }
  /* The same card as a character's (Postcard.svelte), 5 × 3 in. */
  .pc { container-type: inline-size; width: 100%; max-width: 5in; aspect-ratio: 5 / 3; margin: 0 auto 1rem; background: #fffdf8; color: #1d1712; border: 1px solid #c9b896; border-radius: 6px; box-shadow: 0 2px 10px rgb(0 0 0 / 0.12); overflow: hidden; position: relative; }
  .pc :global(.tap) { all: unset; box-sizing: border-box; }
  .missing { padding: 1rem; color: #7a6a55; }
  .page { max-width: 7.3in; margin: 0 auto 1rem; padding: 0.6in; background: #fff; color: #1d1712; box-shadow: 0 1px 4px rgb(0 0 0 / 0.25); font-family: Georgia, serif; }
  .page h1 { margin: 0; font-size: 1.8rem; }
  .page .sub { margin: 0.2rem 0 1rem; color: #5b4a36; font-style: italic; }
  .page dl { display: grid; grid-template-columns: 7rem 1fr; gap: 0.3rem 0.8rem; margin: 0 0 1rem; }
  .page dt { color: #5b4a36; }
  .page dd { margin: 0; }
  .page .text { white-space: pre-line; line-height: 1.4; }
  @media print {
    .pc { width: 5in; max-width: none; height: calc(3in - 2px); aspect-ratio: auto; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: #fff; break-after: page; }
    .page { max-width: none; padding: 0; margin: 0; box-shadow: none; break-after: page; }
  }
</style>
