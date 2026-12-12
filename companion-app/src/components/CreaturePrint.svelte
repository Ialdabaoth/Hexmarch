<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { BESTIARY, isHuge } from '../bestiary/bestiary';
  import { settingsRules } from '../rules/rules';
  import { layoutFor, pageRule, sizeLabel, sizeStyle } from '../lib/layout/layouts';
  import { creatureScope, levelLabel, textBlocks, type PrintMonster } from '../lib/layout/creature-scope';
  import type { Scope } from '../lib/layout/values';
  import LayoutNodes, { type LayoutFrame } from './layout/LayoutNodes.svelte';

  // A bestiary creature printed (Heph 2026-12-08): an index card like a player's, its front the same layout as a
  // character's and its back the book's text. Huge creatures print the whole entry on a letter page instead, until
  // Heph's page design for them arrives.
  let { refs }: { refs: string[] } = $props();
  let rules = $derived(settingsRules(app.settings.rules));
  let lay = $derived(layoutFor(rules.id));
  let monsters = $derived(refs.map((r) => BESTIARY.get(r) as PrintMonster | undefined).filter((m): m is PrintMonster => !!m));
  let small = $derived(monsters.filter((m) => !isHuge(m, rules)));
  let pages = $derived(monsters.filter((m) => isHuge(m, rules)));
  const frame: LayoutFrame = { actions: {} };
  const MIN = 0.6;
  let box: HTMLElement | undefined = $state();

  // Where a creature's text goes on to another back: line numbers into its text split at "\n".
  let breaks = $state<Record<string, number[]>>({});
  $effect(() => { void refs; breaks = {}; });
  const linesOf = (m: PrintMonster) => String((creatureScope(m, rules).me as { text: string }).text).split('\n');

  // Each creature: its front, then one back or more ("(cont.)"); the skills sit on the first back, the page on the last.
  interface Face { key: string; m: PrintMonster; surface: 'card-front' | 'creature-back'; scope: Scope; from: number; to: number }
  let faces = $derived(
    small.flatMap((m): Face[] => {
      const base = creatureScope(m, rules), d = base.me as Record<string, unknown>, lines = linesOf(m);
      const at = [0, ...(breaks[m.ref] ?? []), lines.length];
      return [
        { key: `${m.ref}#front`, m, surface: 'card-front', scope: base, from: 0, to: 0 },
        ...at.slice(0, -1).map((from, part): Face => {
          const to = at[part + 1];
          const text = lines.slice(from, to).join('\n').trim();
          return {
            key: `${m.ref}#${part}`, m, surface: 'creature-back', from, to,
            scope: { ...base, me: { ...d, text, ...(part ? { name: `${m.name} (cont.)`, skills: { threshold: '', list: '' } } : {}), ...(to < lines.length ? { page: '' } : {}) } }
          };
        })
      ];
    })
  );

  // The back's text shrinks until it fits, down to MIN of its size; past that, what doesn't fit moves to another back.
  function fit(root: HTMLElement) {
    const more: Record<string, number[]> = {};
    for (const sec of root.querySelectorAll<HTMLElement>('section[data-key]')) {
      const f = faces.find((x) => x.key === sec.dataset.key);
      for (const el of sec.querySelectorAll<HTMLElement>('.fit')) {
        el.style.fontSize = '';
        let size = parseFloat(getComputedStyle(el).fontSize);
        const min = size * MIN;
        // a creature over several backs prints them all at the smallest size, so they match
        if (f && breaks[f.m.ref]?.length) { size = min; el.style.fontSize = `${size}px`; }
        const over = () => el.scrollHeight > el.clientHeight + 1;
        while (over() && size > min) {
          size *= 0.95;
          el.style.fontSize = `${size}px`;
        }
        if (!over() || !f || f.to - f.from < 2) continue;
        const lines = linesOf(f.m).slice(f.from, f.to), total = lines.reduce((n, l) => n + l.length + 1, 0);
        const share = (el.clientHeight / el.scrollHeight) * 0.92 * total;
        let n = 0, cut = f.from + 1;
        for (let i = 0; i < lines.length - 1; i++) { n += lines[i].length + 1; if (n > share) break; cut = f.from + i + 1; }
        more[f.m.ref] = [...(more[f.m.ref] ?? breaks[f.m.ref] ?? []), cut].sort((a, b) => a - b);
      }
    }
    if (Object.keys(more).length) breaks = { ...breaks, ...more };
  }
  $effect(() => {
    void faces;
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
  {@html `<style>${pages.length && !small.length ? pageRule(lay, 'page-1', '0.6in') : pageRule(lay, 'card-front')}</style>`}
</svelte:head>

<div class="no-print toolbar">
  <div class="row">
    <button class="ghost" onclick={() => (app.view = { name: 'rules' })}>‹ Rules</button>
    <div class="grow"></div>
    <button class="primary" onclick={savePdf} disabled={!monsters.length}>Save as PDF</button>
  </div>
  <p class="small muted">
    {#if small.length}A {sizeLabel(lay, 'card-front')} card per creature, front and back.{/if}
    {#if pages.length}Huge creatures print their whole entry on a {sizeLabel(lay, 'page-1')} page.{/if}
    In the print dialog, choose "Save as PDF" (on iPhone, pinch out on the preview, then Share).
  </p>
</div>

<div bind:this={box}>
  {#each faces as f (f.key)}
    <section class="pc {lay?.scope ?? ''}" data-key={f.key} style={sizeStyle(lay, f.surface) ?? sizeStyle(lay, 'card-front')} aria-label="{f.m.name}, {f.surface === 'card-front' ? 'front' : 'back'}">
      {#if lay?.surfaces[f.surface]}<LayoutNodes nodes={lay.surfaces[f.surface]!} scope={f.scope} {frame} />
      {:else}<p class="missing">This ruleset's module has no {f.surface === 'card-front' ? 'front' : 'back'} for a creature card.</p>{/if}
    </section>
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
      {#each textBlocks(m.text ?? m.summary) as b, i (i)}
        {#if b.kind === 'chart'}
          <table class="chart">
            <thead><tr><th>2d6</th><th>Location</th><th>Hit points</th><th>Damage</th></tr></thead>
            <tbody>{#each b.rows as r, j (j)}<tr><td>{r.roll}</td><td>{r.location}</td><td>{r.hp}</td><td class="track"></td></tr>{/each}</tbody>
          </table>
        {:else}<p class="text">{b.text}</p>{/if}
      {/each}
    </article>
  {/each}
</div>

<style>
  .toolbar { margin-bottom: 1rem; }
  /* The same card as a character's (Postcard.svelte), at the layout's size. */
  .pc { container-type: inline-size; width: 100%; max-width: var(--sheet-w); aspect-ratio: var(--sheet-ar); margin: 0 auto 1rem; background: #fffdf8; color: #1d1712; border: 1px solid #c9b896; border-radius: 6px; box-shadow: 0 2px 10px rgb(0 0 0 / 0.12); overflow: hidden; position: relative; }
  .pc :global(.tap) { all: unset; box-sizing: border-box; }
  .missing { padding: 1rem; color: #7a6a55; }
  .page { max-width: 7.3in; margin: 0 auto 1rem; padding: 0.6in; background: #fff; color: #1d1712; box-shadow: 0 1px 4px rgb(0 0 0 / 0.25); font-family: Georgia, serif; }
  .page h1 { margin: 0; font-size: 1.8rem; }
  .page .sub { margin: 0.2rem 0 1rem; color: #5b4a36; font-style: italic; }
  .page dl { display: grid; grid-template-columns: 7rem 1fr; gap: 0.3rem 0.8rem; margin: 0 0 1rem; }
  .page dt { color: #5b4a36; }
  .page dd { margin: 0; }
  .page .text { white-space: pre-line; line-height: 1.4; margin: 0 0 0.7em; }
  /* A huge creature's hit location chart, with a blank column to mark damage in. */
  .chart { border-collapse: collapse; margin: 0 0 0.9em; width: 100%; }
  .chart th, .chart td { border: 1px solid #c9b896; padding: 0.25em 0.5em; text-align: left; }
  .chart th { font-weight: 400; color: #5b4a36; }
  .chart .track { width: 35%; }
  .chart tr { break-inside: avoid; }
  @media print {
    .pc { width: var(--sheet-w); max-width: none; height: calc(var(--sheet-h) - 2px); aspect-ratio: auto; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: #fff; break-after: page; }
    .page { max-width: none; padding: 0; margin: 0; box-shadow: none; break-after: page; }
  }
</style>
