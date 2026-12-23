<script lang="ts">
  import { wikiForClass } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import { createSheet } from '../lib/sheet';
  import {
    creationStep, defaultTalents, rollAbilities, rollOrigin, talentSpreadValid, zeroAbilities,
    type Abilities
  } from '../lib/character';
  import {
    DEFAULT_RULES, RULESETS, isBuiltInRules, isPickableRules, originLabel, rulesFor, settingsRules,
    type CreationStep, type OriginRollStep,
    type AbilityId, type ClassId, type OriginId, type TalentId
  } from '../rules/rules';

  import { campaignRulesId } from '../lib/campaign';
  import { rollDie } from '../lib/dice';
  import { rollStature } from '../lib/stature';
  import { hasProcedure, procedureChoices, runProcedure, type ProcedureEntry } from '../rules/procedures';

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
  // The rules' creation steps, in order (rules.json "creation"); a step whose "when" fails is skipped.
  let rollStep = $derived(creationStep('roll', rules));
  let spreadStep = $derived(creationStep('spread', rules));
  let rollItems = $derived(rules.attributeGroup(rollStep?.group ?? '')?.items ?? []);
  let spreadGroup = $derived(rules.attributeGroup(spreadStep?.group ?? ''));
  // A roll of one die needing this number or more, by the spread group's check (E9 skills: d6, so 4+ is 50%).
  let chance = $derived.by(() => {
    const sides = Number(/^d(\d+)$/.exec(rules.checks[spreadGroup?.check ?? '']?.dice ?? '')?.[1] ?? 0);
    return (need: number) => (sides ? Math.round((100 * Math.min(sides, Math.max(0, sides + 1 - need))) / sides) : null);
  });
  let talentBase = $state<Record<TalentId, number>>(defaultTalents(zeroAbilities(), startRules));
  let classId = $state<ClassId>(startRules.origins[0].classes[0]);
  let firstTraining = $state<TalentId | undefined>(undefined);
  // A creation "feat" step (an option's level-one feat): the feat named.
  let firstFeat = $state('');
  // Creation "procedure" steps (a rolled starting spellbook): what each rolled, by step name.
  let procRuns = $state<Record<string, ProcedureEntry>>({});
  // Creation "pick" steps: the value picked for each choice attribute, by attribute id.
  let picks = $state<Record<string, string>>({});
  const itemOf = (id: string | undefined) => rules.attributes.flatMap((g) => g.items).find((x) => x.id === id);
  const optionsOf = (id: string | undefined) => ((itemOf(id)?.options as unknown[]) ?? []).map((o) => (typeof o === 'string' ? { id: o, label: o } : (o as { id: string; label?: string }))).map((o) => ({ id: o.id, label: o.label ?? o.id }));
  let swapA = $state<AbilityId>(startRules.abilities[0]?.id ?? '');
  let swapB = $state<AbilityId>(startRules.abilities[1]?.id ?? '');
  let swapped = $state(false);

  // The origin with its subtype's enhanced ability, when the subtype brings one (trolls).
  let o = $derived(rules.originFor(origin, subtype));
  let cls = $derived(rules.getClass(classId));
  let me = $derived(rules.me(classId, { ...picks, ...abilities }, 1));
  let steps = $derived(rules.creation.filter((st) => rules.stepApplies(st, me)));
  let training = $derived(steps.some((st) => st.do === 'train'));
  let featStep = $derived(steps.find((st) => st.do === 'feat'));
  let ready = $derived((rolled || manual) && talentSpreadValid(abilities, talentBase, rules) && (!training || !!firstTraining) && (!featStep || !!firstFeat.trim()) && steps.every((st) => st.do !== 'pick' || !!picks[st.attribute ?? '']));

  // Switching rules starts the character over: origins and classes differ.
  function pickRules(id: string) {
    rulesId = id;
    if (!campaign) app.updateSettings({ rules: id });
    originSteps = [];
    abilities = zeroAbilities();
    talentBase = defaultTalents(abilities, rulesFor(id));
    rolls = {};
    manual = false;
    firstTraining = undefined;
    firstFeat = '';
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
    const r = rollAbilities(o, Math.random, rules);
    abilities = r.abilities;
    rolls = r.rolls;
    talentBase = defaultTalents(abilities, rules);
    rolled = true;
    manual = false;
    swapped = false;
  }

  function setManual(id: AbilityId, v: number) {
    const [lo, hi] = rules.attributeGroup(rollStep?.group ?? '')?.range ?? [-Infinity, Infinity];
    abilities[id] = Math.max(lo, Math.min(hi, Math.round(v) || 0));
    talentBase = defaultTalents(abilities, rules);
  }

  // Optional rule (p. 8, E9 p. 2): humans may swap one pair of abilities.
  function swap() {
    if (swapA === swapB) return;
    [abilities[swapA], abilities[swapB]] = [abilities[swapB], abilities[swapA]];
    [rolls[swapA], rolls[swapB]] = [rolls[swapB], rolls[swapA]];
    talentBase = defaultTalents(abilities, rules);
    swapped = true;
  }

  // Each ability shifts min(3, |score|) of its three talents. At 0 or ±3 there's nothing
  // to choose; at ±1 or ±2 one talent differs from the other two, and tapping a talent
  // makes it that odd one out.
  function oddChoice(ability: AbilityId): boolean {
    const n = Math.min(spreadStep?.spread?.max ?? 0, Math.abs(abilities[ability] ?? 0));
    return n > 0 && n < spreadItems(ability).length;
  }

  function oddValues(ability: AbilityId): [odd: number, rest: number] {
    const sp = spreadStep!.spread!;
    const v = abilities[ability];
    const target = v > 0 ? sp.up : sp.down;
    // Fewer moved than not: the moved one is the odd one out; more moved: the one left behind is.
    return Math.min(sp.max, Math.abs(v)) * 2 < spreadItems(ability).length ? [target, sp.base] : [sp.base, target];
  }

  function setOdd(ability: AbilityId, id: string) {
    if (!oddChoice(ability)) return;
    const [odd, rest] = oddValues(ability);
    for (const x of spreadItems(ability)) talentBase[x.id] = x.id === id ? odd : rest;
  }

  // The spread group's items under one attribute (E9: the three skills of an ability).
  function spreadItems(owner: string) {
    const by = spreadStep?.spread?.by ?? '';
    return (spreadGroup?.items ?? []).filter((x) => x[by] === owner);
  }

  function used(id: AbilityId): string {
    const r = rolls[id];
    if (!r) return '';
    const sorted = [...r].sort((a, b) => a - b);
    // More dice than the plain roll: the origin's enhanced or deficient dice, which drop one.
    const plain = Number(/^(\d+)d/.exec(rollStep?.roll?.dice ?? '')?.[1] ?? r.length);
    if (r.length > plain) {
      const enhanced = o.enhanced.includes(id);
      return `${r.join(' ')} (drop ${enhanced ? sorted[0] : sorted[sorted.length - 1]})`;
    }
    return r.join(' ');
  }

  function runStep(st: CreationStep) {
    procRuns[st.step] = runProcedure(rules.procedures, st.procedure!, (sides) => rollDie(sides));
  }
  // Or pick the result from a dropdown instead of rolling it (Heph 2026-12-11: roll or choose the spellbook).
  function chooseStep(st: CreationStep, value: string) {
    const ch = procedureChoices(rules.procedures, st.procedure!);
    if (!ch || value === '') return;
    procRuns[st.step] = runProcedure(rules.procedures, st.procedure!, (sides) => rollDie(sides), {}, { [ch.as]: Number(value) });
  }
  // The dropdown shows the option the last roll (or pick) landed on.
  function chosenValue(st: CreationStep): string {
    const ch = procedureChoices(rules.procedures, st.procedure!), first = procRuns[st.step]?.rolls[0];
    if (!ch || !first) return '';
    const hit = ch.options.filter((o) => o.value <= first.total).sort((a, b) => b.value - a.value)[0];
    return hit ? String(hit.value) : '';
  }
  // The names of what a procedure step gained, from the list it goes into.
  function gainedNames(st: CreationStep): string[] {
    const list = (cls.parts ?? [cls]).flatMap((p) => p.resources?.lists ?? []).find((l) => l.id === st.into);
    const catalog = rules.equipment.magicOf(list?.holds?.system);
    return (procRuns[st.step]?.gains ?? []).map((id) => catalog.find((m) => m.id === id)?.name ?? id);
  }

  async function create() {
    // Only the procedure steps that apply to this character, and were rolled.
    const gained: Record<string, string[]> = {};
    for (const st of steps) if (st.do === 'procedure' && st.into && procRuns[st.step]) (gained[st.into] ??= []).push(...procRuns[st.step].gains);
    // Only picks whose step applies to this character.
    const attributes = Object.fromEntries(steps.filter((st) => st.do === 'pick' && st.attribute && picks[st.attribute]).map((st) => [st.attribute!, picks[st.attribute!]]));
    const sheet = createSheet({ rules: rulesId, campaign: campaign?.campaign.id, name, origin, subtype, form, classId, abilities, talentBase, firstTraining, ...(featStep ? { firstFeat } : {}), gained, attributes, notes: rollStature(rules.getOrigin(origin)) });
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

  {#each steps as st, i (st.step)}
    {#if st.do === 'origin'}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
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


    {:else if st.do === 'roll'}
    <section class="card">
      <div class="row">
        <h3 class="grow">{i + 1}. {st.label}</h3>
        <button class="primary" onclick={doRollAbilities}>{rolled ? 'Reroll' : `Roll ${st.roll?.dice ?? ''}`}</button>
      </div>
      {#if st.enter}<label class="check small"><input type="checkbox" bind:checked={manual} /> Edit/Keep these abilities (for an existing character)</label>{/if}
      <div class="abilities">
        {#each rollItems as a}
          <div class="ab">
            <div class="small muted">{a.short ?? a.label}{o.enhanced.includes(a.id) ? ' [+]' : o.deficient.includes(a.id) ? ' [−]' : ''}</div>
            {#if manual}
              <input type="number" min={rules.attributeGroup(rollStep?.group ?? '')?.range?.[0]} max={rules.attributeGroup(rollStep?.group ?? '')?.range?.[1]} value={abilities[a.id]} oninput={(e) => setManual(a.id, +(e.target as HTMLInputElement).value)} />
            {:else}
              <div class="score">{rolled ? (abilities[a.id] > 0 ? '+' : '') + abilities[a.id] : '—'}</div>
              {#if rolled}<div class="tiny muted">{used(a.id)}</div>{/if}
            {/if}
            {#if rolled || manual}<div class="tiny muted">{rules.scoreLabel(abilities[a.id])}</div>{/if}
          </div>
        {/each}
      </div>
      {#if rolled && st.swap?.origins.includes(origin)}
        <details>
          <summary class="small muted">{st.swap.label}</summary>
          <div class="row">
            <select class="grow" bind:value={swapA} disabled={swapped}>{#each rollItems as a}<option value={a.id}>{a.short ?? a.label}</option>{/each}</select>
            <select class="grow" bind:value={swapB} disabled={swapped}>{#each rollItems as a}<option value={a.id}>{a.short ?? a.label}</option>{/each}</select>
            <button onclick={swap} disabled={swapped || swapA === swapB}>Swap</button>
          </div>
        </details>
      {/if}
    </section>
    {:else if !(rolled || manual)}
      <!-- The rest waits for the scores. -->
    {:else if st.do === 'spread'}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      {#if st.about}<p class="small muted">{st.about}</p>{/if}
      {#each rollItems.filter((a) => spreadItems(a.id).length) as a}
        {@const v = abilities[a.id]}
        {@const choose = oddChoice(a.id)}
        <div class="talentrow" role="group" aria-label="{a.label} {st.label}">
          <span class="small muted">{a.short ?? a.label} {v > 0 ? '+' : ''}{v}</span>
          {#each spreadItems(a.id) as t}
            {@const odd = choose && talentBase[t.id] === oddValues(a.id)[0]}
            <button class="tal" class:moved={talentBase[t.id] !== spreadStep?.spread?.base} class:odd disabled={!choose} aria-pressed={choose ? odd : undefined}
              onclick={() => setOdd(a.id, t.id)}>{t.label} <span class="need"><b>{talentBase[t.id]}+</b>{#if chance(talentBase[t.id]) !== null} <span class="chance">({chance(talentBase[t.id])}%)</span>{/if}</span></button>
          {/each}
        </div>
      {/each}
      {#if !talentSpreadValid(abilities, talentBase, rules)}<p class="small failure">Pick the right number for each one.</p>{/if}
    </section>

    {:else if st.do === 'class'}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      <select bind:value={classId}>
        {#each o.classes.map((id) => rules.getClass(id)) as c}
          <option value={c.id}>{c.name} ({(c.parts ?? [c]).map((p) => p.kind).join(' + ')})</option>
        {/each}
      </select>
      <p class="small muted">
        Hit die {rules.hitDieLabel(rules.me(classId, abilities, 1))}, starting HP {rules.startingHp(rules.me(classId, abilities, 1))}.
        {cls.martial ? `${cls.martial}.` : ''} See {cls.book ?? rules.name} <PageRef page={cls.page} href={wikiForClass(rules.id, classId.split('+')[0])} />.
      </p>
    </section>
    {:else if st.do === 'train'}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      <select id="first-training" aria-label={st.label} bind:value={firstTraining}>
        <option value={undefined}>Choose…</option>
        {#each rules.trainableAt(cls, 1) as t}<option value={t}>{rules.attributeLabel(t)}</option>{/each}
      </select>
    </section>
    {:else if st.do === 'feat'}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      <input bind:value={firstFeat} list="first-feats" placeholder={st.label} aria-label={st.label} />
      {#if cls.feats}<datalist id="first-feats">{#each cls.feats as f}<option value={f}></option>{/each}</datalist>{/if}
      {#if st.about}<p class="small muted">{st.about}</p>{/if}
    </section>
    {:else if st.do === 'procedure' && st.procedure}
    {@const run = procRuns[st.step]}
    {@const choices = procedureChoices(rules.procedures, st.procedure)}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      <div class="row">
        {#if choices}
          <select class="grow" aria-label={st.label} title="Choose one instead of rolling" value={chosenValue(st)} onchange={(e) => chooseStep(st, (e.target as HTMLSelectElement).value)}>
            <option value="">Choose…</option>
            {#each choices.options as o (o.value)}<option value={String(o.value)}>{o.label}</option>{/each}
          </select>
        {/if}
        <button onclick={() => runStep(st)} disabled={!hasProcedure(rules.procedures, st.procedure)} title={hasProcedure(rules.procedures, st.procedure) ? 'Roll for it' : `The rules have no "${st.procedure}" procedure`}>{run ? 'Roll again' : 'Roll'}</button>
      </div>
      {#if run}
        <p class="small">{gainedNames(st).join(', ') || 'Nothing'}</p>
        {#if run.rolls.some((r) => !r.chosen)}<p class="small muted">Rolled {run.rolls.filter((r) => !r.chosen).map((r) => `${r.label ?? r.roll} ${r.total}`).join(', ')}.</p>{/if}
        {#each run.warnings as w}<p class="small failure">{w}</p>{/each}
      {/if}
      {#if st.about}<p class="small muted">{st.about}</p>{/if}
    </section>
    {:else if st.do === 'pick' && st.attribute}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      <select aria-label={st.label} bind:value={picks[st.attribute]}>
        <option value={undefined}>Choose…</option>
        {#each optionsOf(st.attribute) as o}<option value={o.id}>{o.label}</option>{/each}
      </select>
      {#if st.about}<p class="small muted">{st.about}</p>{/if}
    </section>
    {:else if st.do === 'name'}
    <section class="card">
      <h3>{i + 1}. {st.label}</h3>
      <input placeholder="Character name" bind:value={name} />
      <p class="small muted">Starting gear: {cls.gear}. You can edit it on the sheet.</p>
    </section>
    {/if}
  {/each}
  {#if rolled || manual}
    <button class="primary" style="width:100%" disabled={!ready} onclick={create}>Create character</button>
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
