<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { wikiForClass } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import {
    hitDieLabel, meOf,
    type Character
  } from '../lib/character';
  import { characterEdits } from '../lib/layout/edits';
  import { sheetView } from '../lib/render';
  import { layoutFor, papersOf } from '../lib/layout/layouts';
  import PaperPages from './PaperPages.svelte';
  import NotesEditor from './NotesEditor.svelte';
  import { prepCasts, usePrep } from '../lib/prep';
  import QuickPopup from './QuickPopup.svelte';
  import { sheetScope } from '../lib/layout/sheet-scope';
  import { layoutMods, layoutRoll, rollEntry } from '../lib/layout/roll';
  import type { Check } from '../lib/layout/parse';
  import LayoutNodes from './layout/LayoutNodes.svelte';
  import { downloadJson, slug } from '../lib/storage';
  import { exportSheet } from '../lib/campaign';
  import { PARTS, partsIn, type Part } from '../lib/sheet';
  import { isWebImageUrl } from '../lib/portraits';
  import type { RollMod } from '../lib/roll-mods';
  import Followers from './Followers.svelte';
  import Magic from './Magic.svelte';
  import Pools from './Pools.svelte';
  import { preparedOf } from '../lib/resources';
  import Effects from './Effects.svelte';
  import MagicItems from './MagicItems.svelte';
  import XpPanel from './XpPanel.svelte';
  import GearEditor from './GearEditor.svelte';
  import GearPicker from './GearPicker.svelte';

  let { id, section }: { id: string; section?: string } = $props();

  // Opened at a section, e.g. from a link on the card (hexmarch-go to="inventory" or "inventory.hands"): jump to it.
  $effect(() => {
    if (section) untrack(() => void openAt(section));
  });
  async function openAt(to: string) {
    // A panel lives in the Panels view, not on the paper.
    if (paper) setPaper(false);
    const [panel, spot] = to.split('.');
    if (!opened.includes(panel)) fold(panel, true);
    await tick();
    const d = document.getElementById(panel);
    if (d instanceof HTMLDetailsElement) d.open = true;
    (spot ? document.getElementById(`spot-${spot}`) : d)?.scrollIntoView({ block: 'start' });
  }

  // c is computed from c.sheet; edits go to the sheet and c follows.
  let c = $derived(app.character(id)) as Character | undefined;
  let cls = $derived(c ? c.rules.getClass(c.classId) : undefined);
  let confirmDelete = $state(false);
  let partInput = $state<HTMLInputElement>();
  const PART_LABELS: Record<Part, string> = { stats: 'Stats', gear: 'Gear', knowledge: 'Knowledge', flavor: 'Name, portrait and notes' };

  // A part file (or a whole character) for this character: its parts replace the ones here.
  async function loadPart(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !c) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.id !== c.id) throw new Error(`That file is for another character${data?.flavor?.name ? ` (${data.flavor.name})` : ''}`);
      await app.importCharacters(data);
      const got = partsIn(data);
      app.notify(`Loaded ${got.length ? got.map((p) => PART_LABELS[p].toLowerCase()).join(', ') : 'the whole sheet'}`);
    } catch (err) {
      app.notify(err instanceof SyntaxError ? "That file isn't JSON" : (err as Error).message);
    }
  }
  let portrait = $derived(c ? app.portraitSrc(c.data.portrait) : '');
  let webUrl = $state<string | null>(null);

  async function setPortrait(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file || !c) return;
    try {
      await app.setPortraitFile(c.data, file);
    } catch {
      app.notify("Couldn't read that image");
    }
    (e.target as HTMLInputElement).value = '';
  }

  async function useWebUrl() {
    if (!c || webUrl === null || !isWebImageUrl(webUrl)) return;
    await app.setPortrait(c.data, webUrl);
    webUrl = null;
  }

  function save() {
    app.persist();
  }

  let view = $derived(c ? sheetView(c.data, c.state) : undefined);
  let lay = $derived(c ? layoutFor(c.rules.id) : undefined);
  let scope = $derived(view ? sheetScope(view, { live: true, edit: false }) : undefined);

  // The screen sheet is the module's layout (screen.html, Heph 2026-12-09); its roll buttons roll here.
  async function roll(check: Check, value: unknown, o: { label?: string; min?: number; mod?: RollMod }) {
    if (!c || !view) return;
    try {
      const r = layoutRoll(view, check, value, o);
      if (r) await app.record(rollEntry(c, r));
    } catch (e) {
      app.notify((e as Error).message);
    }
  }

  // The values the module's screen layout may change (its HP and XP controls).
  let edit = $derived(c ? characterEdits(c, save, (e) => void app.record(e)) : undefined);

  let pickingGear = $state<string | null>(null);

  // Panels (screen.html) or Paper (the record sheet's art, paper-N.html; Heph 2026-12-12), remembered on this device.
  const MODE_KEY = 'hexmarch-sheet-mode';
  let paper = $state((() => {
    try {
      return localStorage.getItem(MODE_KEY) === 'paper';
    } catch {
      return false;
    }
  })());
  let hasPaper = $derived(papersOf(lay).length > 0);
  function setPaper(on: boolean) {
    paper = on;
    try {
      localStorage.setItem(MODE_KEY, on ? 'paper' : 'panels');
    } catch {
      // storage blocked: the switch still works, just not remembered
    }
  }
  // A box on the paper opens the module's quick popup, as on the card; one without a popup opens its panel.
  let quick = $state<{ to: string; quick: string; value: unknown } | null>(null);
  function paperGo(to: string, q: string | undefined, value: unknown) {
    if (q && lay?.surfaces[`quick-${q}`]) quick = { to, quick: q, value };
    else {
      setPaper(false);
      void openAt(to);
    }
  }

  async function remove() {
    await app.remove(id);
    app.view = { name: 'list' };
  }
  // Each panel folds away and starts folded (Heph 2026-11-09). The ones opened are remembered on this device.
  const OPEN_KEY = 'hexmarch-sheet-open';
  let opened = $state<string[]>((() => {
    try {
      const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  })());
  function fold(name: string, open: boolean) {
    if (open === opened.includes(name)) return;
    opened = open ? [...opened, name] : opened.filter((x) => x !== name);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(opened));
    } catch {
      // storage blocked: the panels still fold, just not remembered
    }
  }
</script>

<!-- The module's own stylesheet (layout.css, scoped to its layout), as on the card. -->
<svelte:head>{#if lay?.css}{@html `<style data-layout="${lay.module}">${lay.css}</style>`}{/if}</svelte:head>

{#if c && cls}
  <div class="row top">
    <button class="ghost" onclick={() => (app.view = { name: 'list' })}>‹ Card</button>
    {#if hasPaper}
      <div class="modes" role="group" aria-label="Sheet view">
        <button class={paper ? 'ghost' : 'primary'} aria-pressed={!paper} title="The sheet as folding panels" onclick={() => setPaper(false)}>Panels</button>
        <button class={paper ? 'primary' : 'ghost'} aria-pressed={paper} title="The sheet drawn on the record sheet's pages: tap a number to roll it, a box to change it" onclick={() => setPaper(true)}>Paper</button>
      </div>
    {/if}
  </div>
  {#snippet paperPortrait(cls: string)}
    <label class="{cls} paper-portrait" title="Set portrait">
      {#if portrait}<img src={portrait} alt="Portrait of {c!.name}" />{/if}
      <input class="pick" type="file" accept="image/*" aria-label="Set portrait" onchange={setPortrait} />
    </label>
  {/snippet}
  {#if paper && hasPaper && lay && scope}
    <PaperPages {lay} {scope} frame={{ roll, modifiers: (check) => layoutMods(c!.rules, check), actions: { prep: (i, cast) => usePrep(c!, Number(i), cast) }, choices: { prep: (i) => prepCasts(view!, Number(i)) }, go: paperGo, edit, pick: (slot) => (pickingGear = slot), portrait: paperPortrait }} />
    {#if quick && view}
      <QuickPopup character={c} {view} {lay} quick={quick.quick} value={quick.value} onclose={() => (quick = null)} onfull={() => { const to = quick!.to; quick = null; setPaper(false); void openAt(to); }} />
    {/if}
  {:else}
  <div class="ident">
    <!-- A real file input under the finger: iOS won't always open a picker from a script. -->
    <label class="portrait">
      {#if portrait}<img src={portrait} alt="Portrait of {c.name}" />{:else}<span>+ Portrait</span>{/if}
      <input class="pick" type="file" accept="image/*" aria-label="Set portrait" onchange={setPortrait} />
    </label>
    <div class="grow">
      <input class="name" bind:value={c.data.name} onchange={save} aria-label="Character name" />
      <p class="muted small">
        {c.rules.characterName(meOf(c), c.data.subtype, c.data.form)} · Hit die {hitDieLabel(c)} · {cls.book ?? c.rules.name} <PageRef page={cls.page} href={wikiForClass(c.rules.id, c.classId.split('+')[0])} />
      </p>
      <div class="row portrait-actions">
        {#if c.data.portrait}<button class="ghost small clear" onclick={() => app.setPortrait(c!.data, '')}>Remove portrait</button>{/if}
        {#if webUrl === null}<button class="ghost small clear" onclick={() => (webUrl = c!.data.portrait.startsWith('https://') ? c!.data.portrait : '')}>Use a web link</button>{/if}
      </div>
      {#if webUrl !== null}
        <form class="row" onsubmit={(e) => { e.preventDefault(); useWebUrl(); }}>
          <input class="grow" bind:value={webUrl} placeholder="https://…/portrait.png" aria-label="Portrait web link" autocapitalize="off" autocomplete="off" inputmode="url" />
          <button class="primary" type="submit" disabled={!isWebImageUrl(webUrl)}>Use</button>
          <button class="ghost" type="button" onclick={() => (webUrl = null)}>Cancel</button>
        </form>
      {/if}
    </div>
  </div>


  <!-- What the layout pieces can't build yet (Heph 2026-12-12: everything else is the ruleset's screen.html). -->
  {#snippet effects(_value?: unknown)}<Effects character={c!} />{/snippet}
  {#snippet levelup(_value?: unknown)}<XpPanel character={c!} />{/snippet}

  {#snippet magic(_value?: unknown)}{#if preparedOf(c!.rules.getClass(c!.classId))}<Magic character={c!} />{/if}<Pools character={c!} />{/snippet}

  {#snippet retinue(_value?: unknown)}<Followers character={c!} />{/snippet}

  {#snippet gearPanel(_value?: unknown)}
  <GearEditor character={c!} />
  <MagicItems magic={c!.magic} />
  <label for="notes">Notes, feats, spells</label>
  <NotesEditor bind:value={c!.data.notes} onchange={save} />
  {/snippet}

  <!-- The panels and their order are the module's (layout/screen.html); the widgets are the app's own editors. -->
  {#if lay?.surfaces.screen && scope}
    <div class={lay.scope}>
      <LayoutNodes nodes={lay.surfaces.screen} {scope} frame={{ roll, modifiers: (check) => layoutMods(c!.rules, check), actions: {}, go: (to) => openAt(to), widgets: { effects, levelup, magic, gear: gearPanel, retinue }, edit, pick: (slot) => (pickingGear = slot), panels: { open: (n) => opened.includes(n), toggle: fold } }} />
    </div>
  {:else}
    <p class="missing">This ruleset's module has no screen layout (layout/screen.html).</p>
  {/if}
  {/if}

  <h2>Manage</h2>
  <div class="row">
    <button class="primary" onclick={() => (app.view = { name: 'render', id: c!.id, mode: 'postcard' })}>Print card</button>
    <button onclick={() => (app.view = { name: 'render', id: c!.id, mode: 'page' })}>Print page</button>
    <button onclick={() => downloadJson(`${slug(c!.name)}.json`, exportSheet(c!.data))}>Export JSON</button>
    <button onclick={() => partInput?.click()}>Load a part</button>
    <input bind:this={partInput} type="file" accept="application/json,.json" hidden onchange={loadPart} />
    {#if confirmDelete}
      <button class="primary" onclick={remove}>Really delete</button>
      <button class="ghost" onclick={() => (confirmDelete = false)}>Keep</button>
    {:else}
      <button class="ghost failure" onclick={() => (confirmDelete = true)}>Delete</button>
    {/if}
  </div>
  <p class="small muted" style="margin:0.4rem 0 0.2rem">Export one part only:</p>
  <div class="row">
    {#each PARTS as part (part)}
      <button class="ghost" onclick={() => downloadJson(`${slug(c!.name)}-${part}.json`, exportSheet(c!.data, [part]))}>{PART_LABELS[part]}</button>
    {/each}
  </div>
  {#if pickingGear}<GearPicker character={c} slot={pickingGear} onclose={() => (pickingGear = null)} onedit={() => void openAt('inventory')} />{/if}
{:else}
  <p>Character not found.</p>
{/if}

<style>
  .ident { display: flex; gap: 0.75rem; align-items: flex-start; }
  .ident .grow { min-width: 0; }
  .portrait {
    width: 84px; height: 84px; padding: 0; flex: none; overflow: hidden;
    border-radius: 12px; border: 1px dashed var(--line); color: var(--muted); font-size: 0.8rem;
    position: relative; display: grid; place-items: center; cursor: pointer;
  }
  .pick { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; font-size: 0; }
  .portrait img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .clear { min-height: 28px; padding: 0; }
  .portrait-actions { gap: 0.75rem; }
  .name { font-family: Georgia, serif; font-size: 1.5rem; font-weight: 700; border-color: transparent; background: transparent; padding-left: 0; }
  .missing { color: var(--muted); }
  .top { justify-content: space-between; }
  .modes { display: flex; gap: 0.25rem; }
  .paper-portrait { display: block; position: relative; cursor: pointer; }
  .paper-portrait img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Sub-headings inside a panel (Carry, Effects) sit clear of what's above them. */
  .panel :global(h3) { margin: 0.9rem 0 0.35rem; }
</style>
