<script lang="ts">
  import { wikiForClass } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import {
    attackThresholds, carrying, equipment, hasExpertise, hitDieLabel,
    type Character
  } from '../lib/character';
  import { damageRoll, expressionRoll, thresholdCheck, type DamagePart } from '../lib/checks';
  import { attributeGroups, checkRoll, type AttributeView, type GroupView } from '../lib/attributes';
  import { downloadJson, slug } from '../lib/storage';
  import { exportSheet } from '../lib/campaign';
  import { PARTS, partsIn, type Part } from '../lib/sheet';
  import { isWebImageUrl } from '../lib/portraits';
  import { originLabel, type CheckDice, type Difficulty, type TalentId } from '../rules/rules';
  import { holdRoll } from '../lib/hold.svelte';
  import Followers from './Followers.svelte';
  import Magic from './Magic.svelte';
  import Effects from './Effects.svelte';
  import MagicItems from './MagicItems.svelte';
  import XpPanel from './XpPanel.svelte';
  import GearEditor from './GearEditor.svelte';
  import GearPicker from './GearPicker.svelte';

  let { id, section }: { id: string; section?: string } = $props();

  // Opened at a section, e.g. from the card's Carry box: jump straight to it.
  $effect(() => {
    if (!section) return;
    const el = document.getElementById(section);
    if (el instanceof HTMLDetailsElement) el.open = true;
    el?.scrollIntoView({ block: 'start' });
  });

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

  async function check(label: string, dice: CheckDice, threshold: number, difficulty: Difficulty, opts: { attack?: boolean } = {}) {
    if (!c) return;
    await app.record(
      thresholdCheck({
        who: c.name,
        label,
        dice,
        threshold,
        difficulty,
        improvedCritical: opts.attack && cls?.improvedCritical
      })
    );
  }

  let groups = $derived(c ? attributeGroups(c) : []);

  // A tap on an attribute rolls its group's check (rules.json "checks").
  function rollAttribute(g: GroupView, a: AttributeView, d: Difficulty) {
    const r = checkRoll(c?.rules.checks[a.check ?? ''], a.label, a.value, d);
    if (!r) return;
    if (r.kind === 'check') check(r.label, r.dice, r.threshold, d);
    else if (r.kind === 'expr') rollExpr(r.label, r.expression);
  }

  async function rollExpr(label: string, expression: string) {
    if (!c) return;
    try {
      await app.record(expressionRoll({ who: c.name, label, expression }));
    } catch (e) {
      app.notify((e as Error).message);
    }
  }

  async function rollDamage(label: string, parts: DamagePart[]) {
    if (!c) return;
    try {
      await app.record(damageRoll({ who: c.name, label, parts }));
    } catch (e) {
      app.notify((e as Error).message);
    }
  }

  function signed(n: number) {
    return (n > 0 ? '+' : '') + n;
  }

  function adjustHp(delta: number) {
    if (!c) return;
    // Damage taken is what the sheet records; HP is max minus damage.
    c.state.damage = Math.max(0, Math.min(2 * c.sheet.hp(), c.state.damage - delta));
    save();
  }

  let pickingGear = $state<'armor' | 'main' | 'off' | null>(null);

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
  function fold(name: string, e: Event) {
    const open = (e.currentTarget as HTMLDetailsElement).open;
    if (open === opened.includes(name)) return;
    opened = open ? [...opened, name] : opened.filter((x) => x !== name);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(opened));
    } catch {
      // storage blocked: the panels still fold, just not remembered
    }
  }
</script>

{#snippet panel(name: string, title: string, body: import('svelte').Snippet, id?: string)}
  <details class="section panel" open={opened.includes(name)} ontoggle={(e) => fold(name, e)} {id}>
    <summary><h2>{title}</h2></summary>
    {@render body()}
  </details>
{/snippet}

{#if c && cls}
  {@const atk = attackThresholds(c)}
  {@const carry = carrying(c)}
  {@const gear = equipment(c)}
  <div class="row">
    <button class="ghost" onclick={() => (app.view = { name: 'list' })}>‹ Card</button>
  </div>
  <div class="ident">
    <!-- A real file input under the finger: iOS won't always open a picker from a script. -->
    <label class="portrait">
      {#if portrait}<img src={portrait} alt="Portrait of {c.name}" />{:else}<span>+ Portrait</span>{/if}
      <input class="pick" type="file" accept="image/*" aria-label="Set portrait" onchange={setPortrait} />
    </label>
    <div class="grow">
      <input class="name" bind:value={c.data.name} onchange={save} aria-label="Character name" />
      <p class="muted small">
        Level {c.level} {originLabel(c.rules, c.origin, c.data.subtype, c.data.form)} {cls.name} · Hit die {hitDieLabel(c)} · {cls.book ?? c.rules.name} <PageRef page={cls.page} href={wikiForClass(c.rules.id, c.classId.split('+')[0])} />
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


  {#snippet status()}
  <section class="card">
    <div class="grid2 vitals">
      <div>
        <div class="small muted">Hit points</div>
        <div class="row hp">
          <button onclick={() => adjustHp(-1)} aria-label="Lose 1 HP">−</button>
          <strong>{c.hp}<span class="muted">/{c.sheet.hp()}</span></strong>
          <button onclick={() => adjustHp(1)} aria-label="Heal 1 HP">+</button>
        </div>
      </div>
      <button class="pickbox" onclick={() => (pickingGear = 'armor')}>
        <span class="small muted">Armor</span>
        <strong>{gear.defense || '—'}</strong>
        <span class="small">{gear.worn?.name ?? 'None worn'}</span>
      </button>
    </div>
  </section>
  <h3>Carry</h3>
  <div class="carry">
    <strong class="card" class:over={carry.encumbered}>{carry.load} / {carry.capacity}</strong>
    <span class="small muted">({carry.burdened ? 'burdened' : carry.encumbered ? 'encumbered' : `encumbered past ${carry.threshold}`})</span>
  </div>
  <Effects character={c!} />
  {/snippet}

  {#snippet attacks()}
  <div class="grid2">
    <button class="stat" use:holdRoll={(d) => check('Melee attack', c.rules.throwDice('attack'), atk.melee, d, { attack: true })}>
      <span>Melee</span><strong>{atk.melee}+</strong>
    </button>
    <button class="stat" use:holdRoll={(d) => check('Ranged attack', c.rules.throwDice('attack'), atk.ranged, d, { attack: true })}>
      <span>Ranged</span><strong>{atk.ranged}+</strong>
    </button>
  </div>
  <div class="grid2 hands">
    <button class="pickbox" onclick={() => (pickingGear = 'main')}>
      <span class="small muted">Main hand</span>
      <strong>{gear.main?.name ?? 'Empty'}</strong>
    </button>
    <button class="pickbox" disabled={gear.main?.size === 'heavy'} onclick={() => (pickingGear = 'off')}>
      <span class="small muted">Off hand</span>
      <strong>{gear.bothHands ? 'Main weapon two-handed' : gear.off?.name ?? 'Empty'}</strong>
    </button>
  </div>
  <div class="row">
    <button onclick={() => rollDamage(`${gear.main?.name ?? 'Unarmed'} damage`, gear.damageParts)}>Damage {gear.damage}</button>
    <span class="small muted">{gear.damageTypes}</span>
    {#if gear.off?.shield}<span class="small muted">Shield: attacks you see coming are harder.</span>{/if}
  </div>
  {/snippet}

  {#snippet attributeButton(g: GroupView, a: AttributeView)}
    <button class="stat" class:talent={!!g.by} title={a.hint} use:holdRoll={(d) => rollAttribute(g, a, d)}>
      <span>
        {a.short}{#if g.type === 'score'} {a.shown}{/if}{a.expert ? '*' : ''}
        {#each Object.values(a.ref).filter((r) => g.by === undefined || r.id !== a.ref[g.by]?.id) as r}<br /><small class="muted">{r.label}</small>{/each}
      </span>
      {#if g.type !== 'score'}<strong>{a.shown}</strong>{/if}
    </button>
  {/snippet}

  <!-- A panel holding other groups: each item that points at a guest's item (a declared field) shows and rolls that
       one, and the panel's own check becomes a row of small buttons; guests no item points at follow as their own grid. -->
  {#snippet hostBody(g: GroupView, guests: GroupView[])}
    {@const linked = guests.filter((x) => g.items.some((a) => Object.values(a.ref).some((r) => x.items.some((y) => y.id === r.id))))}
    {#if linked.length}
      {@const guest = linked[0]}
      <div class="grid2">
        {#each g.items as a}
          {@const t = guest.items.find((y) => Object.values(a.ref).some((r) => r.id === y.id))}
          {#if t}
            <button class="stat" title={t.hint} use:holdRoll={(d) => rollAttribute(guest, t, d)}>
              <span>{a.short} {a.shown}<br /><small class="muted">vs. {t.label}</small></span>
              <strong>{t.shown}</strong>
            </button>
          {:else}{@render attributeButton(g, a)}{/if}
        {/each}
      </div>
      {#if g.check}
        {@const word = c!.rules.checks[g.check]?.label ?? g.check}
        <h3>{word[0].toUpperCase()}{word.slice(1)} <span class="small muted">({g.dice})</span></h3>
        <div class="row checks">
          {#each g.items as a}<button class="mini" title={a.label} use:holdRoll={(d) => rollAttribute(g, a, d)}>{a.short}</button>{/each}
        </div>
      {/if}
      {#each guests.filter((x) => !linked.includes(x)) as x}{@render groupBody(x)}{/each}
    {:else}
      {@render groupBody(g)}
      {#each guests as x}<h3>{x.label}</h3>{@render groupBody(x)}{/each}
    {/if}
  {/snippet}

  {#snippet groupBody(g: GroupView)}
    {#if g.by}
      <!-- In columns by the group a declared field points at (E9's skills under their abilities). -->
      {@const heads = [...new Map(g.items.map((a) => [a.ref[g.by!]?.id ?? '', a.ref[g.by!]])).values()]}
      <div class="talents" style:grid-template-columns="repeat({heads.length}, 1fr)">
        {#each heads as h}
          <div class="tcol">
            {#if h}<span class="thead">{h.short} {h.shown}</span>{/if}
            {#each g.items.filter((a) => (a.ref[g.by!]?.id ?? '') === (h?.id ?? '')) as a}{@render attributeButton(g, a)}{/each}
          </div>
        {/each}
      </div>
    {:else}
      <div class="grid2">
        {#each g.items as a}{@render attributeButton(g, a)}{/each}
      </div>
    {/if}
  {/snippet}

  {#snippet features()}
  <XpPanel character={c!} />
  <ul class="features">
    {#each cls.features.filter((f) => f.level <= c!.level) as f}
      <li><strong>{f.name}.</strong> {f.summary}</li>
    {/each}
  </ul>
  <p class="small muted">Training: {cls.martial}.</p>
  {#if c.sheet.levels().length > 1 || c.sheet.levels()[0]?.training.length}
    <details>
      <summary class="small muted">Level history</summary>
      <ul class="features small">
        {#each c.sheet.levels() as l}
          <li>
            Level {l.level}: {l.level === 1 ? 'started with ' : '+'}{l.hp} HP{l.training.length ? `, trained ${l.training.map((t) => c.rules.skills.find((x) => x.id === t)!.name).join(', ')}` : ''}{l.feat ? `, ${l.feat}` : ''}
          </li>
        {/each}
      </ul>
    </details>
  {/if}
  {/snippet}

  {#snippet magic()}<Magic character={c!} />{/snippet}

  {#snippet retinue()}<Followers character={c!} />{/snippet}

  {#snippet gearPanel()}
  <GearEditor character={c!} />
  <MagicItems magic={c!.magic} />
  <label for="notes">Notes, feats, spells</label>
  <textarea id="notes" bind:value={c!.data.notes} onchange={save}></textarea>
  {/snippet}

  <!-- Panel order (Heph 2026-11-09). -->
  {@render panel('status', 'Status', status)}
  <!-- One panel per group the rules give (rules.json "attributes"), titled by them. -->
  <!-- A group with "panel" shows inside that group's panel instead (E9's saves beside their abilities). -->
  {#each groups.filter((g) => !g.panel || !groups.some((h) => h.group === g.panel)) as g (g.group)}
    {@const guests = groups.filter((x) => x.panel === g.group)}
    {@const titled = [g, ...guests]}
    {@const dice = titled.map((x) => x.dice).filter(Boolean).at(-1)}
    <details class="section panel" open={opened.includes(g.group)} ontoggle={(e) => fold(g.group, e)}>
      <summary><h2>{titled.map((x) => x.label).join(' and ')}{dice ? ` (${dice})` : ''}</h2></summary>
      {#if guests.length}{@render hostBody(g, guests)}{:else}{@render groupBody(g)}{/if}
      {#if g.items.some((a) => a.expert)}<p class="small muted">* expertise: easy for this class's specialty (see p. {cls.page}). Hold any roll and slide up for Easy or down for Hard.</p>{/if}
    </details>
  {/each}
  {@render panel('attacks', `Attacks (${c.rules.throwDice('attack').dice})`, attacks)}
  {#if cls.magic}{@render panel('magic', 'Magic', magic, 'magic')}{/if}
  {@render panel('features', 'Class features', features)}
  {@render panel('gear', 'Gear', gearPanel, 'inventory')}
  {@render panel('retinue', 'Retinue', retinue)}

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
  {#if pickingGear}<GearPicker character={c} slot={pickingGear} onclose={() => (pickingGear = null)} />{/if}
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
  .vitals strong { font-size: 1.3rem; font-family: Georgia, serif; }
  .hp { gap: 0.35rem; flex-wrap: nowrap; }
  .hp button { min-width: 40px; padding: 0.3rem; }
  .stat { display: flex; justify-content: space-between; align-items: center; text-align: left; gap: 0.4rem; }
  .stat strong { font-size: 1.25rem; font-family: Georgia, serif; }
  .checks { gap: 0.3rem; }
  .mini { min-height: 36px; padding: 0.2rem 0.55rem; }
  .talents { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.4rem; }
  .tcol { display: flex; flex-direction: column; gap: 0.4rem; min-width: 0; }
  .thead { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); text-align: center; }
  /* Name above threshold so four columns fit a phone. */
  .talent { flex-direction: column; align-items: flex-start; gap: 0; padding: 0.35rem 0.5rem; font-size: 0.85rem; min-width: 0; }
  .talent span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .talent strong { font-size: 1.1rem; }
  .pickbox { display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 0.1rem; }
  .pickbox strong { font-size: 1.2rem; font-family: Georgia, serif; }
  .pickbox:disabled { opacity: 0.5; }
  .hands { margin-top: 0.5rem; }
  .over { color: var(--accent); }
  /* Sub-headings inside a panel (Carry, Effects) sit clear of what's above them. */
  .panel :global(h3) { margin: 0.9rem 0 0.35rem; }
  .carry { display: flex; align-items: baseline; gap: 0.5rem; }
  .carry strong { font-size: 1.3rem; font-family: Georgia, serif; margin: 0; padding: 0.4rem 0.9rem; }
  .features { padding-left: 1.1rem; margin: 0; }
  .features li { margin-bottom: 0.35rem; }
</style>
