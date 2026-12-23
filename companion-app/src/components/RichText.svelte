<script lang="ts">
  import { richText, type Inline } from '../lib/richtext';

  // A note in the minimal rich text (lib/richtext.ts), drawn as elements; links open in a new tab.
  let { text, cls = '' }: { text: string; cls?: string } = $props();
  let blocks = $derived(richText(text));
</script>

{#snippet spans(xs: Inline[])}{#each xs as x, i (i)}{#if x.t === 'text'}{x.text}{:else if x.t === 'b'}<strong>{@render spans(x.children)}</strong>{:else if x.t === 'i'}<em>{@render spans(x.children)}</em>{:else if x.t === 'u'}<u>{@render spans(x.children)}</u>{:else if x.t === 'link'}<a href={x.href} target="_blank" rel="noopener noreferrer">{@render spans(x.children)}</a>{/if}{/each}{/snippet}

<div class="rich {cls}">
  {#each blocks as b, i (i)}
    {#if b.t === 'h' && b.level === 1}<h3>{@render spans(b.children)}</h3>
    {:else if b.t === 'h'}<h4>{@render spans(b.children)}</h4>
    {:else if b.t === 'hr'}<hr />
    {:else if b.t === 'p'}<p>{#each b.lines as line, j (j)}{#if j}<br />{/if}{@render spans(line)}{/each}</p>
    {/if}
  {/each}
</div>

<style>
  .rich :global(h3) { font-size: 1.15em; margin: 0.8em 0 0.3em; }
  .rich :global(h4) { font-size: 1em; margin: 0.7em 0 0.25em; }
  .rich :global(p) { margin: 0 0 0.6em; }
  .rich :global(hr) { border: 0; border-top: 1px solid currentColor; opacity: 0.5; margin: 0.8em 0; }
  .rich > :global(:first-child) { margin-top: 0; }
</style>
