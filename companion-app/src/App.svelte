<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from './lib/app.svelte';
  import { requestPersistence } from './lib/storage';
  import Home from './components/Home.svelte';
  import Builder from './components/Builder.svelte';
  import Sheet from './components/Sheet.svelte';
  import DicePanel from './components/DicePanel.svelte';
  import Rules from './components/Rules.svelte';
  import Inbox from './components/Inbox.svelte';
  import Settings from './components/Settings.svelte';
  import Campaign from './components/Campaign.svelte';
  import CustomEquipment from './components/CustomEquipment.svelte';
  import RollResult from './components/RollResult.svelte';
  import Render from './components/Render.svelte';
  import Cards from './components/Cards.svelte';
  import CreaturePrint from './components/CreaturePrint.svelte';
  import HoldMenu from './components/HoldMenu.svelte';

  onMount(() => {
    app.load();
    requestPersistence();
    // back in front: Scribe may have changed the bot or the backlog script, and posts may have come in while away
    const again = () => document.visibilityState === 'visible' && app.loaded && void app.loadBotTokens().then(() => app.catchUpAgain());
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  });

  // The Inbox shows as an envelope: 📩 when something is waiting, ✉️ when not.
  let tabs = $derived([
    { name: 'inbox', label: app.unread ? '📩' : '✉️', aria: app.unread ? `Inbox, ${app.unread} unread` : 'Inbox' },
    { name: 'list', label: 'Party' },
    { name: 'campaign', label: 'Campaign' },
    { name: 'rules', label: 'Rules' },
    { name: 'settings', label: '⚙️', aria: 'Settings' }
  ] as const);

  // Referee mode: hold the campaign channel's live reader while the app is open (engine/gateway.ts).
  $effect(() => {
    void [app.loaded, app.mode, app.discordHooks, app.discordBot];
    void app.listenDiscord();
  });

  // The window's title follows the campaign in use; a printout sets its own while it is open.
  $effect(() => {
    if (app.loaded && !['render', 'cards', 'creature'].includes(app.view.name)) document.title = app.title;
  });

  let active = $derived(['build', 'sheet', 'render'].includes(app.view.name) ? 'list' : ['equipment', 'cards', 'creature'].includes(app.view.name) ? 'rules' : app.view.name);
  let diceOpen = $state(false);
</script>

<main class:printable={['render', 'cards', 'creature'].includes(app.view.name)}>
  {#if app.loaded && app.mode === 'referee' && app.asCharacter}
    <p class="as-bar no-print small">Referee, as <strong>{app.me?.name ?? 'a character'}</strong> · <button class="link" onclick={() => app.viewAs('')}>All parties</button></p>
  {/if}
  {#if !app.loaded}
    <p class="muted">Loading…</p>
  {:else if app.view.name === 'list'}
    <Home />
  {:else if app.view.name === 'build'}
    <Builder />
  {:else if app.view.name === 'sheet'}
    {#key app.view.id}
      <Sheet id={app.view.id} section={app.view.section} />
    {/key}
  {:else if app.view.name === 'render'}
    <Render id={app.view.id} mode={app.view.mode} />
  {:else if app.view.name === 'cards'}
    <Cards refs={app.view.refs} />
  {:else if app.view.name === 'creature'}
    <CreaturePrint refs={app.view.refs} />
  {:else if app.view.name === 'rules'}
    <Rules />
  {:else if app.view.name === 'inbox'}
    <Inbox />
  {:else if app.view.name === 'settings'}
    <Settings />
  {:else if app.view.name === 'campaign'}
    <Campaign />
  {:else if app.view.name === 'equipment'}
    <CustomEquipment />
  {/if}
</main>

{#if diceOpen}<DicePanel onclose={() => (diceOpen = false)} />{/if}
{#if !['render', 'cards', 'creature'].includes(app.view.name) && !diceOpen}
  <button class="dice-fab no-print" onclick={() => (diceOpen = true)} aria-label="Dice and roll history" title="Dice">
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2 21 7v10l-9 5-9-5V7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 2 7.5 12 12 22M12 2l4.5 10L12 22M3 7l4.5 5L3 17M21 7l-4.5 5L21 17M7.5 12h9" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>
  </button>
{/if}

<RollResult />
<HoldMenu />

{#if app.handoff}
  <div class="toast handoff no-print" role="status">
    {#if app.handoff.taken}Sent to {app.handoff.app}, open in another window.{/if}
    <a class="button-like" href={app.handoff.url} target="_blank" rel="noopener" onclick={() => (app.handoff = null)}>Open {app.handoff.app}</a>
    <button class="link" onclick={() => (app.handoff = null)} aria-label="Close">✕</button>
  </div>
{/if}
{#if app.toast}
  <div class="toast no-print" role="status">{app.toast}</div>
{/if}

<nav class="no-print">
  {#each tabs as t}
    <button class:on={active === t.name} class:icon={'aria' in t} aria-label={'aria' in t ? t.aria : undefined} title={'aria' in t ? t.aria : undefined} onclick={() => (app.view = { name: t.name })}>{t.label}</button>
  {/each}
</nav>

<style>
  main {
    max-width: 640px;
    margin: 0 auto;
    padding: calc(1rem + env(safe-area-inset-top)) 16px calc(9rem + env(safe-area-inset-bottom));
  }
  nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    background: var(--card);
    border-top: 1px solid var(--line);
    padding-bottom: env(safe-area-inset-bottom);
    z-index: 10;
  }
  nav button {
    flex: 1;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--muted);
    min-height: 56px;
  }
  nav button.icon {
    font-size: 1.35rem;
  }
  nav button.on {
    color: var(--accent);
    font-weight: 600;
  }
  .dice-fab {
    position: fixed;
    right: max(16px, calc(50% - 320px + 16px));
    bottom: calc(72px + env(safe-area-inset-bottom));
    width: 56px;
    height: 56px;
    min-height: 0;
    padding: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: var(--accent-ink);
    border: 0;
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.25);
    z-index: 12;
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(70px + env(safe-area-inset-bottom));
    background: var(--ink);
    color: var(--bg);
    padding: 0.5rem 1rem;
    border-radius: 999px;
    z-index: 30;
    max-width: calc(100% - 32px);
  }
  .toast.handoff { bottom: calc(120px + env(safe-area-inset-bottom)); border-radius: 12px; display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
  .handoff a { display: inline-block; padding: 0.35rem 0.8rem; border-radius: 6px; background: var(--accent); color: var(--accent-ink); text-decoration: none; }
  .handoff button { color: inherit; }
  .as-bar { margin: 0 0 0.6rem; padding: 0.35rem 0.6rem; border: 1px dashed var(--accent); border-radius: 8px; }
  .as-bar .link { background: none; border: 0; padding: 0; min-height: 0; color: var(--accent); text-decoration: underline; font: inherit; }
</style>
