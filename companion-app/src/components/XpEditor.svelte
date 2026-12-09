<script lang="ts">
  import type { Character } from '../lib/character';
  import XpPanel from './XpPanel.svelte';

  let { character: c, onclose, inline = false }: { character: Character; onclose: () => void; inline?: boolean } = $props();
</script>

<!-- inline: inside a module's quick popup (layout/quick-*.html), which brings its own frame. -->
<div class="scrim no-print" class:inline role="presentation" onclick={() => !inline && onclose()}>
  <div class="box" class:card={!inline} class:inline role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-label="Experience and level up" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <div class="small muted">{c.name} · level {c.level}</div>
    <XpPanel character={c} />
    <button class="primary" onclick={onclose}>Done</button>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: grid; place-items: center; padding: 16px; }
  .box { width: min(360px, 100%); display: flex; flex-direction: column; gap: 0.75rem; }
  .scrim.inline { position: static; inset: auto; background: none; padding: 0; display: block; z-index: auto; }
  .box.inline { width: auto; max-height: none; }
</style>
