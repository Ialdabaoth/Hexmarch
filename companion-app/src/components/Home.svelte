<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { damageRoll, expressionRoll, thresholdCheck } from '../lib/checks';
  import { sheetView, type RollRequest } from '../lib/render';
  import { exportSheets } from '../lib/campaign';
  import { downloadJson } from '../lib/storage';
  import type { WornSlot } from '../lib/gear';
  import Postcard from './Postcard.svelte';
  import HpEditor from './HpEditor.svelte';
  import XpEditor from './XpEditor.svelte';
  import GearPicker from './GearPicker.svelte';
  import EquipPicker from './EquipPicker.svelte';
  import PrepPicker from './PrepPicker.svelte';
  import RollLog from './RollLog.svelte';

  let fileInput = $state<HTMLInputElement>();
  let card = $state<ReturnType<typeof Postcard>>();
  let page = $state(0);
  let editingHp = $state(false);
  let editingXp = $state(false);
  let pickingGear = $state<'armor' | 'main' | 'off' | null>(null);
  let pickingWorn = $state<WornSlot | null>(null);
  let preparingCircle = $state<number | null>(null);
  let jsonText = $state<string | null>(null);
  let tab = $state<'log' | 'backup'>('log');

  // Use a preparation, or prepare a spent one again (it keeps its slot).
  function togglePrep(i: number) {
    const p = active?.data.inventory.prepared[i];
    const magic = active && active.rules.getClass(active.classId).magic;
    if (!p || !magic) return;
    p.spent = !p.spent;
    app.persist();
    app.notify(`${p.spent ? 'Used' : 'Prepared'}: ${p.magic || magic.prepared.toLowerCase()}`);
  }

  async function setPortrait(file: File) {
    if (!active) return;
    try {
      await app.setPortraitFile(active.data, file);
    } catch {
      app.notify("Couldn't read that image");
    }
  }

  // Player mode shows only the character this seat plays.
  let active = $derived(app.seesAs ? app.me : (app.characters.find((c) => c.id === app.settings.activeId) ?? app.party[0]));
  // Player mode before a character is picked: the ones on this device that could play.
  let choices = $derived(app.mode === 'player' && !app.me ? app.characters.filter((c) => c.data.owner !== 'referee') : []);
  let view = $derived(active ? sheetView(active.data, active.state) : undefined);

  // Player mode: the character goes to the referee as a join request until it is in the party (WORKFLOWS.md "Joining").
  let joining = $derived(app.mode === 'player' && !!app.me && !app.state.characters.some((c) => c.id === app.me!.id));
  let sentJoin = $derived(app.requests.find((m) => m.box === 'out' && m.envelope.kind === 'join' && m.envelope.from.character === app.me?.id));
  let playerName = $state('');
  let sending = $state(false);
  $effect(() => {
    if (!playerName && sentJoin?.envelope.from.name) playerName = sentJoin.envelope.from.name;
  });
  async function sendJoin() {
    sending = true;
    try {
      await app.sendJoin(playerName);
    } catch (e) {
      app.notify((e as Error).message);
    } finally {
      sending = false;
    }
  }

  function select(id: string) {
    app.updateSettings({ activeId: id });
    page = 0;
    card?.showPage(0);
  }

  function initials(name: string) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  }

  async function roll(r: RollRequest) {
    if (!active) return;
    try {
      const entry =
        r.kind === 'check'
          ? thresholdCheck({
              who: active.name,
              label: r.label,
              sides: r.sides,
              threshold: r.threshold,
              difficulty: r.difficulty ?? 'normal',
              improvedCritical: r.attack && active.rules.getClass(active.classId).improvedCritical
            })
          : r.kind === 'damage'
            ? damageRoll({ who: active.name, label: r.label, parts: r.parts })
            : expressionRoll({ who: active.name, label: r.label, expression: r.expression, min: r.min });
      await app.record(entry);
    } catch (e) {
      app.notify((e as Error).message);
    }
  }

  async function importText(text: string): Promise<boolean> {
    try {
      const imported = await app.importCharacters(JSON.parse(text));
      app.notify(`Imported ${imported.length} character${imported.length === 1 ? '' : 's'}`);
      return true;
    } catch (err) {
      app.notify(err instanceof SyntaxError ? "That isn't valid JSON" : (err as Error).message);
      return false;
    }
  }

  async function onImport(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    await importText(await file.text());
    if (fileInput) fileInput.value = '';
  }

  // Copy and paste for when files are awkward, as on a phone or between apps.
  function toggleJson() {
    jsonText = jsonText === null ? JSON.stringify(exportSheets(app.sheets), null, 2) : null;
  }

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(jsonText ?? '');
      app.notify('Copied');
    } catch {
      app.notify("Couldn't copy; select the text and copy it instead");
    }
  }

  async function importPasted() {
    if (jsonText && (await importText(jsonText))) jsonText = null;
  }

  // Characters from another campaign (or from this device, while in a campaign) are
  // dimmed: they still open, with that campaign's equipment where the device has it.
  const elsewhere = (c: { data: { campaign?: string } }) => (c.data.campaign ?? '') !== app.campaignId;
  function campaignName(id: string | undefined): string {
    if (!id) return 'This device';
    return Object.values(app.campaigns).find((x) => x.campaign.id === id)?.campaign.name ?? id;
  }
</script>

<nav class="party" aria-label="Party">
  {#each app.party as c (c.id)}
    <button class="member" class:on={c.id === active?.id} class:elsewhere={elsewhere(c)} onclick={() => select(c.id)} aria-label={c.name}
      title={elsewhere(c) ? `${c.name} (${campaignName(c.data.campaign)})` : c.name}>
      {#if app.portraitSrc(c.data.portrait)}<img src={app.portraitSrc(c.data.portrait)} alt="" />{:else}<span>{initials(c.name)}</span>{/if}
    </button>
  {/each}
  {#if app.mode === 'referee'}<button class="member add" onclick={() => (app.view = { name: 'build' })} aria-label="New character">+</button>{/if}
</nav>

{#if app.mode === 'player' && !app.me}
  <div class="card empty">
    <p>Who do you play in {app.campaign?.campaign.name}?</p>
    {#if choices.length}
      <div class="row">
        {#each choices as c (c.id)}<button onclick={() => app.playAs(c.id)}>{c.name}</button>{/each}
      </div>
      <p class="muted small">Or roll up someone new.</p>
    {:else}
      <p class="muted small">Roll one up, or import a saved sheet from the Character tab below.</p>
    {/if}
    <button class="primary" onclick={() => (app.view = { name: 'build' })}>New character</button>
  </div>
{/if}

{#if joining && app.me}
  <div class="card join">
    {#if sentJoin}
      <p>{app.me.name}'s request to join was sent {new Date(sentJoin.envelope.sent).toLocaleDateString()}. <button class="link" onclick={() => (app.view = { name: 'inbox' })}>Follow it in the Inbox</button></p>
    {:else}
      <p>{app.me.name} isn't in the party yet. When the character is ready, send it to the referee.</p>
    {/if}
    <div class="row">
      <input placeholder="Your name, for the referee" bind:value={playerName} aria-label="Your name" />
      <button class:primary={!sentJoin} disabled={sending} onclick={sendJoin}>{sentJoin ? 'Send again' : 'Send to the referee'}</button>
    </div>
    {#if !app.channelOf(app.invitation?.party || app.partyId).post}<p class="small muted">This campaign has no mailbox yet, so the request is saved as a file. Send that file to your referee however you like.</p>{/if}
  </div>
{/if}

{#if active && view}
  {#if active.data.owner === 'referee'}<p class="small muted elsewhere-note">{active.name} is an NPC you run. <button class="link" onclick={() => (app.view = { name: 'campaign' })}>Back to Creatures</button></p>{/if}
  {#if elsewhere(active)}<p class="small muted elsewhere-note">From {campaignName(active.data.campaign)}, not the campaign you're in.</p>{/if}
  <Postcard bind:this={card} {view} layout="carousel" onroll={roll} onpage={(i) => (page = i)} onhp={() => (editingHp = true)} onportraitfile={setPortrait} onxp={() => (editingXp = true)} ongear={(slot) => (pickingGear = slot)} oncarry={() => (app.view = { name: 'sheet', id: active!.id, section: 'inventory' })} onprep={togglePrep} onprepslot={(n) => (preparingCircle = n)} onequip={(s) => (pickingWorn = s)} />
  {#if pickingGear}<GearPicker character={active} slot={pickingGear} onclose={() => (pickingGear = null)} />{/if}
  {#if pickingWorn}<EquipPicker character={active} slot={pickingWorn} onclose={() => (pickingWorn = null)} />{/if}
  {#if preparingCircle !== null}<PrepPicker character={active} circle={preparingCircle} onclose={() => (preparingCircle = null)} />{/if}
  {#if editingXp}<XpEditor character={active} onclose={() => (editingXp = false)} />{/if}
  {#if editingHp}<HpEditor character={active} onclose={() => (editingHp = false)} />{/if}

  <div class="pager">
    {#each ['Front', 'Back'] as label, i}
      <button class:on={page === i} onclick={() => { page = i; card?.showPage(i); }}>{label}</button>
    {/each}
    <button class="print" onclick={() => (app.view = { name: 'render', id: active!.id, mode: 'postcard' })} title="Print the card or the full sheet, or save it as a PDF">Print</button>
  </div>
{:else if app.mode === 'referee'}
  <div class="card empty">
    <p>No characters yet.</p>
    <p class="muted small">Roll one up, or import a saved sheet.</p>
    <button class="primary" onclick={() => (app.view = { name: 'build' })}>New character</button>
  </div>
{/if}

<section class="tabs-panel">
  <div class="tabs" role="tablist">
    <button role="tab" aria-selected={tab === 'log'} class:on={tab === 'log'} onclick={() => (tab = 'log')}>Session</button>
    <button role="tab" aria-selected={tab === 'backup'} class:on={tab === 'backup'} onclick={() => (tab = 'backup')}>Character</button>
  </div>
  {#if tab === 'log'}
    {#if active}
      <p class="small muted hint">Tap a number to roll it, or hold and slide up for Easy, down for Hard. Tap HP, XP, armor, a hand or the portrait to change them. Swipe to turn the card over.</p>
    {/if}
    <RollLog />
  {:else}
    <div class="backup">
      {#if active}
        <div class="row actions">
          <button class="primary grow" onclick={() => (app.view = { name: 'sheet', id: active.id })}>Edit</button>
        </div>
      {/if}
      <div class="row">
        <button onclick={() => downloadJson('hexmarch-characters.json', exportSheets(app.sheets))} disabled={!app.sheets.length}>Export all (JSON)</button>
        <button onclick={() => fileInput?.click()}>Import JSON</button>
        <input bind:this={fileInput} type="file" accept="application/json,.json" hidden onchange={onImport} />
        <button onclick={toggleJson}>{jsonText === null ? 'Show JSON (copy / paste)' : 'Hide JSON'}</button>
      </div>
      {#if jsonText !== null}
        <textarea class="json" bind:value={jsonText} spellcheck="false" aria-label="Characters as JSON"></textarea>
        <div class="row">
          <button onclick={copyJson}>Copy</button>
          <button onclick={() => (jsonText = '')}>Clear</button>
          <button class="primary" onclick={importPasted} disabled={!jsonText.trim()}>Import pasted</button>
        </div>
      {/if}
      {#if app.unreadable}<p class="small failure">{app.unreadable} saved character{app.unreadable === 1 ? '' : 's'} can't be opened, probably from a campaign this device no longer has. They're kept, and open again once that campaign is back on this device.</p>{/if}
      <p class="muted small">Characters live only on this device. Export a backup now and then, or to move them to another phone.</p>
    </div>
  {/if}
</section>

<style>
  .party {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding: 2px 2px 10px;
    margin-bottom: 4px;
    scrollbar-width: none;
  }
  .member {
    flex: none;
    width: 52px;
    height: 52px;
    min-height: 0;
    padding: 0;
    border-radius: 50%;
    overflow: hidden;
    border: 2px solid var(--line);
    background: var(--card);
    font: 700 1rem Georgia, serif;
    color: var(--muted);
  }
  .member.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); color: var(--accent); }
  .member img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .member.elsewhere { filter: grayscale(0.85) brightness(0.8); opacity: 0.7; border-style: dotted; }
  .member.elsewhere.on { opacity: 1; }
  .elsewhere-note { text-align: center; margin: 0 0 0.4rem; }
  .member.add { border-style: dashed; font-size: 1.4rem; }
  .pager { position: relative; display: flex; justify-content: center; gap: 0.5rem; margin-top: 0.6rem; }
  /* Front and Back stay centred; Print sits at the right end of the same line. */
  .pager .print { position: absolute; right: 0; top: 0; }
  .pager button { min-height: 32px; padding: 0.2rem 0.9rem; border-radius: 999px; font-size: 0.85rem; }
  .pager button.on { background: var(--ink); color: var(--bg); border-color: var(--ink); }
  .hint { margin: 0 0 0.6rem; }
  .actions { margin-bottom: 0.75rem; }
  .empty { text-align: center; }
  .empty p { margin: 0.25rem 0 0.75rem; }
  .tabs-panel { margin-top: 0.75rem; }
  .tabs { display: flex; border-bottom: 1px solid var(--line); margin-bottom: 0.6rem; }
  .tabs button { flex: 1; min-height: 40px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: none; color: var(--muted); font-size: 0.9rem; }
  .tabs button.on { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
  .backup .row { flex-wrap: wrap; }
  .json { width: 100%; box-sizing: border-box; height: 14rem; margin: 0.5rem 0; font: 0.75rem/1.35 ui-monospace, Menlo, monospace; }
  .link { background: none; border: 0; padding: 0; min-height: 0; color: var(--accent); text-decoration: underline; font: inherit; }
  .join p { margin: 0 0 0.5rem; }
  .join .row input { flex: 1; min-width: 0; }
</style>
