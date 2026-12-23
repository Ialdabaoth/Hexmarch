<script lang="ts">
  import { tick } from 'svelte';
  import { applyMark, SAFE_HREF } from '../lib/richtext';
  import RichText from './RichText.svelte';

  // "Notes, feats, spells" with minimal rich text (Heph 2026-12-23): the buttons put the marks in (lib/richtext.ts),
  // Preview shows it as it prints (page 4 of the printout).
  let { value = $bindable(''), onchange, id = 'notes' }: { value: string; onchange: () => void; id?: string } = $props();
  let area = $state<HTMLTextAreaElement>();
  let preview = $state(false);
  let linking = $state<{ from: number; to: number } | null>(null);
  let href = $state('https://');

  async function mark(m: 'b' | 'i' | 'u' | 'h' | 'hr' | 'link', url = '') {
    const from = linking?.from ?? area?.selectionStart ?? value.length;
    const to = linking?.to ?? area?.selectionEnd ?? value.length;
    const r = applyMark(value, from, to, m, url);
    value = r.text;
    onchange();
    await tick();
    area?.focus();
    area?.setSelectionRange(r.from, r.to);
  }
  function startLink() {
    linking = { from: area?.selectionStart ?? value.length, to: area?.selectionEnd ?? value.length };
    href = 'https://';
  }
  async function addLink() {
    if (!SAFE_HREF.test(href.trim())) return;
    await mark('link', href.trim());
    linking = null;
  }
</script>

<div class="row tools" role="toolbar" aria-label="Formatting">
  <button type="button" class="ghost small" title="Heading: the line starts with #" disabled={preview} onclick={() => mark('h')}>H</button>
  <button type="button" class="ghost small" title="Bold: **words**" disabled={preview} onclick={() => mark('b')}><b>B</b></button>
  <button type="button" class="ghost small" title="Italics: *words*" disabled={preview} onclick={() => mark('i')}><i>I</i></button>
  <button type="button" class="ghost small" title="Underline: __words__" disabled={preview} onclick={() => mark('u')}><u>U</u></button>
  <button type="button" class="ghost small" title="A line across: --- on a line of its own" disabled={preview} onclick={() => mark('hr')}>―</button>
  <button type="button" class="ghost small" title="Link: [words](https://…)" disabled={preview} onclick={startLink}>Link</button>
  <span class="grow"></span>
  <button type="button" class="ghost small" aria-pressed={preview} title="Show the notes as they print (page 4 of the printout)" onclick={() => (preview = !preview)}>{preview ? 'Edit' : 'Preview'}</button>
</div>
{#if linking}
  <form class="row link" onsubmit={(e) => { e.preventDefault(); void addLink(); }}>
    <input class="grow" bind:value={href} aria-label="Link address" placeholder="https://…" autocapitalize="off" autocomplete="off" inputmode="url" />
    <button class="primary" type="submit" disabled={!SAFE_HREF.test(href.trim())} title="Only web (https://) and mail (mailto:) links">Add link</button>
    <button class="ghost" type="button" onclick={() => (linking = null)}>Cancel</button>
  </form>
{/if}
{#if preview}
  <div class="card preview">{#if value.trim()}<RichText text={value} />{:else}<p class="muted small">Nothing written yet.</p>{/if}</div>
{:else}
  <textarea {id} bind:this={area} bind:value {onchange}></textarea>
{/if}

<style>
  .tools { gap: 0.25rem; margin-bottom: 0.3rem; flex-wrap: wrap; }
  .tools button { min-width: 36px; min-height: 32px; padding: 0.2rem 0.5rem; }
  .link { margin-bottom: 0.4rem; }
  .preview { min-height: 6rem; }
  textarea { min-height: 10rem; }
</style>
