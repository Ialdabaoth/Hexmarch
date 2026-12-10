<script lang="ts">
  import { wikiPage } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import { beastFollower, blankFollower, meOf, quickFollower, talentThreshold, type Character, type Follower } from '../lib/character';
  import { BESTIARY, levelOf } from '../bestiary/bestiary';
  import { thresholdCheck } from '../lib/checks';
  import { loyaltyStep } from '../rules/rules';
  import { fillName } from '../rules/names';
  import { holdRoll } from '../lib/hold.svelte';
  import { combine, stepMod, worst, type RollMod } from '../lib/roll-mods';

  let { character: c }: { character: Character } = $props();

  let open = $state<string | null>(null);
  // Animals and fey beasts a beast companion can be taken from (the bestiary, pp. 143-150).
  let companions = $derived(BESTIARY.companions(c.rules));

  let followers = $derived(c.data.followers.filter((f) => f.kind === 'follower'));
  let beasts = $derived(c.data.followers.filter((f) => f.kind === 'beast'));
  // How many followers, and how many hit dice of beast companions, the rules' "followers" and "beasts" formulas
  // allow (E9: by Bearing; MM druids by Survival). Without a "beasts" formula there are no beast companions.
  let me = $derived(meOf(c));
  let limit = $derived(c.rules.named('followers', me));
  let beastLimit = $derived(c.rules.hasFormula('beasts') ? c.rules.named('beasts', me) || null : null);
  let beastHd = $derived(beasts.reduce((s, b) => s + b.hitDice, 0));
  let disgruntled = $derived(followers.some((f) => c.rules.attitudes.disgruntled?.includes(f.attitude)));
  // The skills and save the rules run a retinue by (rules.json "retinue").
  let ret = $derived(c.rules.retinue);
  let directSkill = $derived(ret.direct ?? '');
  let directAt = $derived(directSkill ? talentThreshold(c, directSkill) : 0);
  let overLimit = $derived(followers.length > limit);

  function save() {
    app.persist();
  }

  // Loyalty sets the step on the rules' spectrum (p. 30; an attitude the rules don't name is the worst step). A
  // disgruntled follower or an oversized retinue moves managing the others one step worse.
  const mods = $derived(c.rules.modifiers());
  function followerMod(f: Follower): RollMod {
    const step = loyaltyStep(f.attitude, c.rules.attitudes);
    const d = step ? stepMod(mods, step) : worst(mods);
    const best = c.rules.attitudes?.table.at(-1)?.name;
    if (f.kind === 'follower' && (overLimit || (disgruntled && f.attitude !== best))) return combine(mods, d, worst(mods));
    return d;
  }

  // A follower's class comes from its leader's ruleset; one it doesn't know is classless.
  function classOf(f: Follower) {
    return f.classId && c.rules.hasClass(f.classId) ? c.rules.getClass(f.classId) : undefined;
  }

  function followerAttack(f: Follower): number {
    return c.rules.named(classOf(f) ? 'melee' : 'npcattack', c.rules.me(f.classId, f.abilities, f.level));
  }

  // Loyalty sets the base difficulty; holding the button adds circumstances on top.
  async function morale(f: Follower, circumstance: RollMod) {
    await app.record(
      thresholdCheck({ who: `${f.name} (${c.name})`, label: `Morale (${c.rules.attributeLabel(ret.morale ?? '')})`, dice: c.rules.throwDice('save'), threshold: c.rules.derivedById(ret.morale ?? '', c.rules.me(f.classId, f.abilities, f.level)), mod: combine(c.rules.modifiers('save'), followerMod(f), circumstance) })
    );
  }

  async function attack(f: Follower, mod: RollMod) {
    await app.record(
      thresholdCheck({
        who: `${f.name} (${c.name})`,
        label: 'Melee attack',
        dice: c.rules.throwDice('attack'),
        threshold: followerAttack(f),
        mod,
        improvedCritical: classOf(f)?.improvedCritical ?? false
      })
    );
  }

  async function direct(f: Follower, circumstance: RollMod) {
    await app.record(
      thresholdCheck({ who: c.name, label: `Direct ${f.name} (${c.rules.attributeLabel(directSkill)})`, dice: c.rules.throwDice('skill'), threshold: directAt, mod: combine(c.rules.modifiers('skill'), followerMod(f), circumstance) })
    );
  }

  function add(f: Follower) {
    c.data.followers.push(f);
    open = f.id;
    save();
  }

  // A beast from the bestiary; the picker goes back to its first line after each pick.
  function addBeast(picker: HTMLSelectElement) {
    const m = BESTIARY.get(picker.value);
    if (m) add(beastFollower(c.rules, m));
    picker.value = '';
  }

  function remove(f: Follower) {
    c.data.followers = c.data.followers.filter((x) => x.id !== f.id);
    save();
  }

  function hp(f: Follower, delta: number) {
    f.hp = Math.max(0, Math.min(f.hpMax, f.hp + delta));
    save();
  }
</script>

<p class="small muted">
  Followers {followers.length} / {limit} (from {c.rules.attributeLabel(directSkill)} {directAt}+).
  {#if beastLimit !== null}Beast companions {beastHd} / {beastLimit} HD (from {c.rules.attributeLabel(ret.beasts ?? '')}).{/if}
</p>
{#if overLimit}<p class="small failure">Over your {c.rules.attributeLabel(directSkill)} limit: managing followers is harder until some leave.</p>{/if}
{#if disgruntled}<p class="small failure">A disgruntled follower makes managing the rest harder.</p>{/if}

{#each c.data.followers as f (f.id)}
  <div class="card follower">
    <button class="head" onclick={() => (open = open === f.id ? null : f.id)}>
      <span class="grow">
        <strong>{f.name}</strong>
        <span class="small muted">{f.kind === 'beast' ? fillName(c.rules.names.beast, { hd: f.hitDice }) : c.rules.characterName(c.rules.me(f.classId, {}, f.level, { origin: f.origin }), undefined, undefined, 'follower')} · HP {f.hp}/{f.hpMax}</span>
      </span>
      <span class="chip">{f.attitude}</span>
    </button>
    <div class="row actions">
      <button onclick={() => hp(f, -1)} aria-label="Lose 1 HP">−HP</button>
      <button onclick={() => hp(f, 1)} aria-label="Heal 1 HP">+HP</button>
      <button use:holdRoll={{ mods: c.rules.modifiers('attack'), onroll: (m) => attack(f, m) }}>Attack {followerAttack(f)}+</button>
      <button use:holdRoll={{ mods: c.rules.modifiers('save'), onroll: (m) => morale(f, m) }}>Morale</button>
      {#if f.kind === 'follower'}<button use:holdRoll={{ mods: c.rules.modifiers('skill'), onroll: (m) => direct(f, m) }}>Direct</button>{/if}
    </div>
    {#if open === f.id}
      <div class="edit">
        <div class="grid2">
          <div><label for="fn-{f.id}">Name</label><input id="fn-{f.id}" bind:value={f.name} onchange={save} /></div>
          <div>
            <label for="fa-{f.id}">Attitude</label>
            <select id="fa-{f.id}" bind:value={f.attitude} onchange={save}>
              {#each c.rules.attitudeNames as a}<option value={a}>{a}</option>{/each}
            </select>
          </div>
          {#if f.kind === 'beast'}
            <div><label for="fh-{f.id}">Hit dice</label><input id="fh-{f.id}" type="number" min="1" bind:value={f.hitDice} onchange={save} /></div>
          {:else}
            <div><label for="fl-{f.id}">Level</label><input id="fl-{f.id}" type="number" min="0" max="10" bind:value={f.level} onchange={save} /></div>
          {/if}
          <div><label for="fm-{f.id}">Max HP</label><input id="fm-{f.id}" type="number" min="1" bind:value={f.hpMax} onchange={save} /></div>
        </div>
        {#if classOf(f)}<p class="small muted">{classOf(f)!.name}</p>{/if}
        {#if f.traits.length}<p class="small">Traits: {f.traits.join(', ')}</p>{/if}
        {#if f.kind === 'follower'}
          <label for="fw-{f.id}">Pay</label><input id="fw-{f.id}" bind:value={f.wage} onchange={save} />
        {/if}
        <label for="fnotes-{f.id}">Notes</label>
        <textarea id="fnotes-{f.id}" bind:value={f.notes} onchange={save}></textarea>
        <button class="ghost failure" onclick={() => remove(f)}>Dismiss {f.name}</button>
      </div>
    {/if}
  </div>
{/each}

<div class="row">
  <button onclick={() => add(quickFollower(c.rules))}>Roll a follower</button>
  <button onclick={() => add(blankFollower(c.rules, 'follower'))}>Add follower</button>
  <select aria-label="Add a beast from the bestiary" onchange={(e) => addBeast(e.currentTarget)}>
    <option value="">Add a beast…</option>
    {#each companions as m (m.ref)}<option value={m.ref}>{m.name} · {levelOf(m)} HD · p. {m.page}</option>{/each}
  </select>
  <button onclick={() => add(blankFollower(c.rules, 'beast'))}>Blank beast</button>
</div>
<p class="small muted">Rolled followers use the one-roll NPC table (<PageRef page={258} href={wikiPage('Tables-NPCs')} />). Morale and directing get harder as loyalty drops.</p>

<style>
  .follower { margin-bottom: 0.5rem; padding: 0.6rem; }
  .head { width: 100%; display: flex; align-items: center; gap: 0.5rem; border: 0; background: transparent; padding: 0; text-align: left; min-height: 0; }
  .head .grow { display: flex; flex-direction: column; }
  .actions { margin-top: 0.4rem; gap: 0.3rem; }
  .actions button { min-height: 36px; padding: 0.2rem 0.6rem; font-size: 0.9rem; }
  .edit { margin-top: 0.5rem; border-top: 1px dashed var(--line); }
</style>
