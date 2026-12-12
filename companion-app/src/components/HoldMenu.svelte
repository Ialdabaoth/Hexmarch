<script lang="ts">
  import { holdMenu } from '../lib/hold.svelte';
  import EntryCards from './EntryCards.svelte';
  // Every choice has a card (a magic entry): show the module's cards to pick from.
  const cards = $derived(holdMenu.choices.length && holdMenu.choices.every((c) => c.card) ? holdMenu.choices.map((c) => c.card!) : null);
  // One card at a time (Heph 2026-12-10), the default first; ◀ and ▶ beside the card turn to the others.
  let at = $state(0);
  $effect(() => {
    void holdMenu.choices;
    at = 0;
  });

  // Each choice copies the held button's frame so it reads as a choice about that button.
  const frame = $derived(`width:${holdMenu.w}px; height:${holdMenu.h}px; border-radius:${holdMenu.radius}`);
  // The nearest step on each side carries the arrow nudging toward it.
  const nearest = (sign: number) => holdMenu.steps.filter((s) => Math.sign(s.n) === sign).sort((a, b) => Math.abs(a.n) - Math.abs(b.n))[0];
  const above = $derived(nearest(1));
  const below = $derived(nearest(-1));

  let panel = $state<HTMLElement>();
  // The pick panel stays open after letting go; a press outside it closes it.
  function outside(e: PointerEvent) {
    if ((holdMenu.open === 'pick' || holdMenu.open === 'choose') && panel && !panel.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.held')) holdMenu.close();
  }
  function toggle(id: string) {
    holdMenu.ticked = holdMenu.ticked.includes(id) ? holdMenu.ticked.filter((x) => x !== id) : [...holdMenu.ticked, id];
  }
  // Below the button when there's room, else above.
  const pickTop = $derived(holdMenu.y + holdMenu.h / 2 + 8 + 240 < window.innerHeight ? holdMenu.y + holdMenu.h / 2 + 8 : Math.max(8, holdMenu.y - holdMenu.h / 2 - 248));
</script>

<svelte:window onpointerdown={outside} onkeydown={(e) => e.key === 'Escape' && (holdMenu.open === 'pick' || holdMenu.open === 'choose') && holdMenu.close()} />

{#if holdMenu.open === 'slide'}
  <div class="hold no-print" aria-hidden="true">
    {#each holdMenu.steps as s (s.id)}
      <div class="bubble" class:better={s.n > 0} class:worse={s.n < 0} class:near={s === above || s === below} class:on={holdMenu.hover === s.id}
        style="left:{holdMenu.x}px; top:{holdMenu.y + s.dy}px; {frame}">{s.label}</div>
    {/each}
    <!-- Arrows sit on the nearest choices' near edges, nudging toward them. -->
    {#if above}
      <div class="arrow up" style="left:{holdMenu.x}px; top:{holdMenu.y + above.dy + holdMenu.h / 2}px">
        <svg viewBox="0 0 12 12"><path d="M2.5 8 6 4.5 9.5 8" /></svg>
      </div>
    {/if}
    {#if below}
      <div class="arrow down" style="left:{holdMenu.x}px; top:{holdMenu.y + below.dy - holdMenu.h / 2}px">
        <svg viewBox="0 0 12 12"><path d="M2.5 4 6 7.5 9.5 4" /></svg>
      </div>
    {/if}
  </div>
{:else if holdMenu.open === 'pick'}
  <div class="picks card no-print" role="dialog" aria-label="Roll modifiers" bind:this={panel}
    style="left:{Math.min(Math.max(holdMenu.x, 130), window.innerWidth - 130)}px; top:{pickTop}px">
    {#each holdMenu.picks as p (p.id)}
      <label title={p.about ?? ''}><input type="checkbox" checked={holdMenu.ticked.includes(p.id)} onchange={() => toggle(p.id)} /> {p.label}</label>
    {/each}
    <div class="row">
      <button class="primary grow" onclick={() => holdMenu.roll()}>Roll</button>
      <button class="ghost" onclick={() => holdMenu.close()} aria-label="Cancel">✕</button>
    </div>
  </div>
{:else if holdMenu.open === 'choose' && cards}
  <!-- The choices as the module's cards, one at a time with ◀ ▶ beside it (Heph 2026-12-10); a tap anywhere but the
       card or the arrows closes it. -->
  <div class="choose-cards no-print" role="dialog" tabindex="-1" bind:this={panel}
    onclick={(e) => { if (!(e.target as Element).closest('.entry-card, .pager')) holdMenu.close(); }}
    onkeydown={(e) => e.key === 'Escape' && holdMenu.close()}>
    {#if cards.length > 1}<button class="primary pager" onclick={() => (at = (at + cards.length - 1) % cards.length)} aria-label="Previous">◀︎</button>{/if}
    {#key at}
      <EntryCards rules={cards[at].rules} entries={[cards[at].entry]} stack={cards.length - 1} onpick={() => holdMenu.choose(holdMenu.choices[at].id)} />
    {/key}
    {#if cards.length > 1}<button class="primary pager" onclick={() => (at = (at + 1) % cards.length)} aria-label="Next">▶︎</button>{/if}
  </div>
{:else if holdMenu.open === 'choose'}
  <!-- What a held action can be done as: tap one. -->
  <div class="picks choose card no-print" role="dialog" bind:this={panel}
    style="left:{Math.min(Math.max(holdMenu.x, 130), window.innerWidth - 130)}px; top:{pickTop}px">
    {#each holdMenu.choices as ch, i (ch.id)}
      <button class:primary={i === 0} onclick={() => holdMenu.choose(ch.id)}>{ch.label}</button>
    {/each}
    <button class="ghost" onclick={() => holdMenu.close()} aria-label="Cancel">✕</button>
  </div>
{/if}

<style>
  .hold { position: fixed; inset: 0; z-index: 50; pointer-events: none; background: rgb(0 0 0 / 0.08); }
  .bubble {
    position: absolute;
    transform: translate(-50%, -50%);
    display: grid;
    place-items: center;
    font: 700 1rem Georgia, serif;
    background: #111;
    color: #fff;
    border: 2px solid #111;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
    transition: transform 0.08s ease-out, background 0.08s;
  }
  /* Keep the nearest labels clear of the arrow sitting on their near edge. */
  .near.better { padding-bottom: 12px; }
  .near.worse { padding-top: 12px; }
  .bubble.on { transform: translate(-50%, -50%) scale(1.08); }
  .better.on { background: var(--good); border-color: var(--good); }
  .worse.on { background: var(--accent); border-color: var(--accent); }
  .arrow {
    position: absolute;
    width: 20px;
    height: 20px;
    margin: -10px 0 0 -10px;
    border-radius: 50%;
    border: 2px solid var(--card);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.3);
    display: grid;
    place-items: center;
  }
  .arrow svg { width: 12px; height: 12px; fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  .arrow.up { background: var(--good); animation: nudge-up 0.9s ease-in-out infinite; }
  .arrow.down { background: var(--accent); animation: nudge-down 0.9s ease-in-out infinite; }
  @keyframes nudge-up { 50% { transform: translateY(-3px); } }
  @keyframes nudge-down { 50% { transform: translateY(3px); } }
  @media (prefers-reduced-motion: reduce) { .arrow { animation: none !important; } }
  .picks {
    position: fixed;
    z-index: 50;
    transform: translateX(-50%);
    width: 240px;
    max-height: 240px;
    overflow: auto;
    display: grid;
    gap: 0.3rem;
    padding: 0.6rem;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
  }
  /* The screen behind darkens as for other popups (Heph 2026-12-11). */
  .choose-cards { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; gap: 0; padding: 0 0.25rem; background: rgb(0 0 0 / 0.35); }
  .choose-cards :global(.cards.row) { flex: 0 1 auto; padding: 0.5rem 0.4rem 1.5rem 0; position: relative; z-index: 1; }
  /* Red like the other buttons, in front of the stacked cards' edges (Heph 2026-12-11): they overlap the stack a little
     and sit on top of it. */
  .choose-cards .pager { flex: none; position: relative; z-index: 2; min-width: 2.6rem; height: 3.4rem; padding: 0; font-size: 1.1rem; box-shadow: 0 4px 16px rgb(0 0 0 / 0.35); }
  .choose-cards .pager:first-child { margin-right: -0.6rem; }
  .choose-cards .pager:last-child { margin-left: -1.2rem; }
  .picks label { display: flex; gap: 0.5rem; align-items: center; justify-content: flex-start; margin: 0; font-size: 1rem; }
  .picks input { width: 1.1rem; height: 1.1rem; flex: none; margin: 0; }
</style>
