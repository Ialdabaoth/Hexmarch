<script lang="ts">
  import { wikiForClass } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import { createSheet } from '../lib/sheet';
  import {
    defaultTalents, rollAbilities, rollOrigin, talentSpreadValid, zeroAbilities,
    type Abilities
  } from '../lib/character';
  import {
    DEFAULT_RULES, RULESETS, hasKind, isBuiltInRules, isPickableRules, originLabel, rulesFor, settingsRules,
    type OriginRollStep,
    type AbilityId, type ClassId, type OriginId, type TalentId
  } from '../rules/rules';

  import { campaignRulesId } from '../lib/campaign';

  // A campaign sets the rules; otherwise any of the app's own that aren't private.
  const campaign = app.campaign;
  const choices = campaign ? RULESETS.filter((r) => r.id === campaignRulesId(campaign)) : RULESETS.filter((r) => isBuiltInRules(r.id) && isPickableRules(r.id));
  const startRules = campaign ? choices[0] ?? rulesFor(DEFAULT_RULES) : settingsRules(isBuiltInRules(app.settings.rules) ? app.settings.rules : undefined);
  let rulesId = $state(startRules.id);
  let rules = $derived(rulesFor(rulesId));
  let name = $state('');
  let origin = $state<OriginId>(startRules.origins[0].id);
  let originSteps = $state<OriginRollStep[]>([]);
  // What kind of that origin the roll gave ("Owl faun"), a pucca's form, and a line about it.
  let subtype = $state('');
  let form = $state('');
  let summary = $state('');
  let abilities = $state<Abilities>(zeroAbilities());
  let rolls = $state<Partial<Record<AbilityId, number[]>>>({});
  let rolled = $state(false);
  let manual = $state(false);
  // A talent roll is a d6 that needs this number or more: 6+ is 17%, 5+ 33%, 4+ 50%.
  const d6Chance = (need: number) => Math.round((100 * Math.min(6, Math.max(0, 7 - need))) / 6);
  let talentBase = $state<Record<TalentId, number>>(defaultTalents(zeroAbilities()));
  let classId = $state<ClassId>(startRules.origins[0].classes[0]);
  let firstTraining = $state<TalentId | undefined>(undefined);
  let swapA = $state<AbilityId>('con');
  let swapB = $state<AbilityId>('str');
  let swapped = $state(false);

  // The origin with its subtype's enhanced ability, when the subtype brings one (trolls).
  let o = $derived(rules.originFor(origin, subtype));
  let cls = $derived(rules.getClass(classId));
  let ready = $derived((rolled || manual) && talentSpreadValid(abilities, talentBase) && (!hasKind(cls, 'expert') || !!firstTraining));

  // Switching rules starts the character over: origins and classes differ.
  function pickRules(id: string) {
    rulesId = id;
    if (!campaign) app.updateSettings({ rules: id });
    originSteps = [];
    abilities = zeroAbilities();
    talentBase = defaultTalents(abilities);
    rolls = {};
    manual = false;
    firstTraining = undefined;
    classId = rulesFor(id).origins[0].classes[0];
    pickOrigin(rulesFor(id).origins[0].id);
  }

  function pickOrigin(id: OriginId) {
    origin = id;
    // Picking by hand clears what a roll gave; an origin with its own subtypes starts on the first.
    subtype = rules.getOrigin(id).subtypes?.[0]?.id ?? '';
    form = '';
    summary = '';
    if (!rules.getOrigin(id).classes.includes(classId)) classId = rules.getOrigin(id).classes[0];
    rolled = false;
    swapped = false;
  }

  function doRollOrigin() {
    const r = rollOrigin(rules);
    pickOrigin(r.origin);
    originSteps = r.steps;
    // A troll's 12 lets the player choose: keep the first element until they pick.
    if (r.subtype) subtype = r.subtype;
    form = r.form ?? '';
    summary = r.summary ?? '';
  }

  function doRollAbilities() {
    const r = rollAbilities(o);
    abilities = r.abilities;
    rolls = r.rolls;
    talentBase = defaultTalents(abilities);
    rolled = true;
    manual = false;
    swapped = false;
  }

  function setManual(id: AbilityId, v: number) {
    abilities[id] = Math.max(-3, Math.min(3, Math.round(v) || 0));
    talentBase = defaultTalents(abilities);
  }

  // Optional rule (p. 8, E9 p. 2): humans may swap one pair of abilities.
  function swap() {
    if (swapA === swapB) return;
    [abilities[swapA], abilities[swapB]] = [abilities[swapB], abilities[swapA]];
    [rolls[swapA], rolls[swapB]] = [rolls[swapB], rolls[swapA]];
    talentBase = defaultTalents(abilities);
    swapped = true;
  }

  // Each ability shifts min(3, |score|) of its three talents. At 0 or ±3 there's nothing
  // to choose; at ±1 or ±2 one talent differs from the other two, and tapping a talent
  // makes it that odd one out.
  function oddChoice(ability: AbilityId): boolean {
    const n = Math.abs(abilities[ability]);
    return n === 1 || n === 2;
  }

  function oddValues(ability: AbilityId): [odd: number, rest: number] {
    const v = abilities[ability];
    const target = v > 0 ? 4 : 6;
    return Math.abs(v) === 1 ? [target, 5] : [5, target];
  }

  function setOdd(ability: AbilityId, id: string) {
    if (!oddChoice(ability)) return;
    const [odd, rest] = oddValues(ability);
    for (const x of rules.skills.filter((x) => x.ability === ability)) talentBase[x.id] = x.id === id ? odd : rest;
  }

  function used(id: AbilityId): string {
    const r = rolls[id];
    if (!r) return '';
    const sorted = [...r].sort((a, b) => a - b);
    if (r.length === 4) {
      const enhanced = o.enhanced.includes(id);
      return `${r.join(' ')} (drop ${enhanced ? sorted[0] : sorted[3]})`;
    }
    return r.join(' ');
  }

  async function create() {
    const sheet = createSheet({ rules: rulesId, campaign: campaign?.campaign.id, name, origin, subtype, form, classId, abilities, talentBase, firstTraining });
    await app.add(sheet);
    app.view = { name: 'sheet', id: sheet.id };
  }
</script>

<div class="row">
  <button class="ghost" onclick={() => (app.view = { name: 'list' })}>‹ Back</button>
  <h1 class="grow">New character</h1>
</div>

<div class="stack">
  <section class="card">
    <h3>Rules</h3>
    {#if campaign}
      <p class="small">{rules.name}, for {campaign.campaign.name}{campaign.campaign.referee ? ` (${campaign.campaign.referee}'s game)` : ''}.</p>
    {:else}
      <div class="seg" role="group" aria-label="Rules">
        {#each choices as r}
          <button class:on={rulesId === r.id} onclick={() => pickRules(r.id)}>{r.name}</button>
        {/each}
      </div>
    {/if}
  </section>

  <section class="card">
    <h3>1. Origin</h3>
    <div class="row">
      <select class="grow" value={origin} onchange={(e) => pickOrigin((e.target as HTMLSelectElement).value as OriginId)}>
        {#each rules.origins as x}<option value={x.id}>{x.name}</option>{/each}
      </select>
      <button onclick={doRollOrigin}>Roll {rules.originRoll.tables[rules.originRoll.start].die}</button>
    </div>
    {#if rules.getOrigin(origin).subtypes?.length}
      <label class="small" for="origin-subtype">Kind</label>
      <select id="origin-subtype" bind:value={subtype} onchange={() => (rolled = false)}>
        {#each rules.getOrigin(origin).subtypes ?? [] as s}<option value={s.id}>{s.name}{#if s.enhanced?.length} ({s.enhanced.map((a) => rules.abilities.find((x) => x.id === a)!.short).join(', ')} enhanced){/if}</option>{/each}
      </select>
    {/if}
    <p class="small muted">
      {#if originSteps.length}Rolled {originSteps.map((s) => `${s.table} ${s.roll}`).join(', ')}: {originLabel(rules, origin, subtype, form)}. {/if}
      {#if summary}{summary} {/if}
      {#if o.enhanced.length}Enhanced: {o.enhanced.map((a) => rules.abilities.find((x) => x.id === a)!.short).join(', ')}. Deficient: {o.deficient.map((a) => rules.abilities.find((x) => x.id === a)!.short).join(', ')}.{:else}No adjusted abilities.{/if}
      Height {o.height} in. {o.note ?? ''}
    </p>
  </section>

  <section class="card">
    <div class="row">
      <h3 class="grow">2. Abilities</h3>
      <button class="primary" onclick={doRollAbilities}>{rolled ? 'Reroll' : 'Roll in order'}</button>
    </div>
    <label class="check small"><input type="checkbox" bind:checked={manual} /> Edit/Keep these abilities (for an existing character)</label>
    <div class="abilities">
      {#each rules.abilities as a}
        <div class="ab">
          <div class="small muted">{a.short}{o.enhanced.includes(a.id) ? ' [+]' : o.deficient.includes(a.id) ? ' [−]' : ''}</div>
          {#if manual}
            <input type="number" min="-3" max="3" value={abilities[a.id]} oninput={(e) => setManual(a.id, +(e.target as HTMLInputElement).value)} />
          {:else}
            <div class="score">{rolled ? (abilities[a.id] > 0 ? '+' : '') + abilities[a.id] : '—'}</div>
            {#if rolled}<div class="tiny muted">{used(a.id)}</div>{/if}
          {/if}
          {#if rolled || manual}<div class="tiny muted">{rules.scoreLabel(abilities[a.id])}</div>{/if}
        </div>
      {/each}
    </div>
    {#if rolled && (origin === 'human' || origin === 'barbarian')}
      <details>
        <summary class="small muted">Swap one pair (if your referee allows it)</summary>
        <div class="row">
          <select class="grow" bind:value={swapA} disabled={swapped}>{#each rules.abilities as a}<option value={a.id}>{a.short}</option>{/each}</select>
          <select class="grow" bind:value={swapB} disabled={swapped}>{#each rules.abilities as a}<option value={a.id}>{a.short}</option>{/each}</select>
          <button onclick={swap} disabled={swapped || swapA === swapB}>Swap</button>
        </div>
      </details>
    {/if}
  </section>

  {#if rolled || manual}
    <section class="card">
      <h3>3. Skills</h3>
      <p class="small muted">Each point above or below +0 moves one linked skill to 4+ or 6+. At ±1 or ±2 one skill is the odd one out: tap a skill to make it the odd one out.</p>
      {#each rules.abilities.filter((a) => rules.skills.some((t) => t.ability === a.id)) as a}
        {@const v = abilities[a.id]}
        {@const choose = oddChoice(a.id)}
        <div class="talentrow" role="group" aria-label="{a.name} skills">
          <span class="small muted">{a.short} {v > 0 ? '+' : ''}{v}</span>
          {#each rules.skills.filter((t) => t.ability === a.id) as t}
            {@const odd = choose && talentBase[t.id] === oddValues(a.id)[0]}
            <button class="tal" class:moved={talentBase[t.id] !== 5} class:odd disabled={!choose} aria-pressed={choose ? odd : undefined}
              onclick={() => setOdd(a.id, t.id)}>{t.name} <span class="need"><b>{talentBase[t.id]}+</b> <span class="chance">({d6Chance(talentBase[t.id])}%)</span></span></button>
          {/each}
        </div>
      {/each}
      {#if !talentSpreadValid(abilities, talentBase)}<p class="small failure">Pick the right number of skills for each ability.</p>{/if}
    </section>

    <section class="card">
      <h3>4. Class</h3>
      <select bind:value={classId}>
        {#each o.classes.map((id) => rules.getClass(id)) as c}
          <option value={c.id}>{c.name} ({(c.parts ?? [c]).map((p) => p.kind).join(' + ')})</option>
        {/each}
      </select>
      <p class="small muted">
        Hit die {rules.hitDieLabel(rules.me(classId, abilities, 1))}, starting HP {rules.startingHp(rules.me(classId, abilities, 1))}.
        {cls.martial ? `${cls.martial}.` : ''} See {cls.book ?? rules.name} <PageRef page={cls.page} href={wikiForClass(rules.id, classId.split('+')[0])} />.
      </p>
      {#if hasKind(cls, 'expert')}
        <label for="first-training">Level 1 skill training</label>
        <select id="first-training" bind:value={firstTraining}>
          <option value={undefined}>Choose…</option>
          {#each rules.trainableAt(cls, 1) as t}<option value={t}>{rules.skills.find((x) => x.id === t)!.name}</option>{/each}
        </select>
      {/if}
    </section>

    <section class="card">
      <h3>5. Name</h3>
      <input placeholder="Character name" bind:value={name} />
      <p class="small muted">Starting gear: {cls.gear}. You can edit it on the sheet.</p>
      <button class="primary" style="width:100%" disabled={!ready} onclick={create}>Create character</button>
    </section>
  {/if}
</div>

<style>
  .abilities { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem; margin-top: 0.5rem; }
  .ab { border: 1px solid var(--line); border-radius: 8px; padding: 0.4rem; text-align: center; }
  .score { font-size: 1.4rem; font-family: Georgia, serif; font-weight: 700; }
  .tiny { font-size: 0.72rem; }
  .talentrow { display: flex; gap: 0.35rem; align-items: stretch; margin: 0.4rem 0; }
  .talentrow > span { width: 3.2rem; flex: none; align-self: center; }
  .tal { flex: 1; min-width: 0; min-height: 44px; padding: 0.25rem 0.3rem; font-size: 0.85rem; line-height: 1.2; color: var(--muted); }
  .tal .need { display: block; }
  .tal b { font-size: 0.95rem; color: var(--accent); }
  .tal .chance { font-weight: 400; font-size: 0.8rem; color: var(--ink); }
  .tal:disabled { opacity: 1; background: transparent; border-color: transparent; }
  .tal.moved { color: var(--accent); }
  .tal.odd { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
  details { margin-top: 0.6rem; }
  .seg { display: flex; }
  .seg button { flex: 1; border-radius: 0; min-height: 40px; }
  .seg button:first-child { border-radius: 10px 0 0 10px; }
  .seg button:last-child { border-radius: 0 10px 10px 0; }
  .seg button.on { background: var(--ink); color: var(--bg); border-color: var(--ink); }
</style>
