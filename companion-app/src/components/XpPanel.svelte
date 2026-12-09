<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { hitDieLabel, xpToNext, type Character } from '../lib/character';
  import { levelGain, levelSteps, levelUp, startSecondClass } from '../lib/sheet';
  import { dualChoices } from '../lib/dualclass';
  import { scheduledTraining, type TalentId } from '../rules/rules';

  // XP tally and the level-up steps, shared by the Edit view and the postcard's XP editor.
  let { character: c, onleveled }: { character: Character; onleveled?: () => void } = $props();

  let cls = $derived(c.rules.getClass(c.classId));
  let toNext = $derived(xpToNext(c));
  let leveling = $state(false);
  let levelTraining = $state<TalentId | undefined>(undefined);
  let levelFeat = $state('');
  // Dual-classed with both classes level: which one trains.
  let track = $state<'base' | 'second'>('base');
  let gain = $derived(levelGain(c.data, track));
  let gaining = $derived(c.rules.getClass(gain.id));
  // A second class just taken still owes its first level.
  let owed = $derived(!!c.data.class.second && gain.tracks.secondLevel === 0);
  // The rules' level-up steps for the level being gained (rules.json "levelup").
  let steps = $derived(levelSteps(c.data, track).steps);
  let featStep = $derived(steps.find((s) => s.do === 'feat'));
  let trainStep = $derived(steps.find((s) => s.do === 'train'));
  let schedule = $derived(steps.some((s) => s.do === 'schedule') ? scheduledTraining(gaining, gain.classLevel) : []);
  // A unique feat can't be taken twice.
  let ownedFeats = $derived(new Set(c.data.class.levelups.map((l) => l.feat?.trim().toLowerCase()).filter(Boolean)));
  let freeFeats = $derived((cls.feats ?? []).filter((f) => !ownedFeats.has(f.toLowerCase())));
  let featTaken = $derived(!!featStep?.unique && ownedFeats.has(levelFeat.trim().toLowerCase()));
  // Some origins have their feat chosen for them at a level (an elf's Battle-Trance).
  let forced = $derived(c.rules.getOrigin(c.origin).feats?.[c.level + 1]);
  // Forced feats the character already has aren't offered again either.
  let forcedFree = $derived((forced ?? []).filter((f) => !ownedFeats.has(f.toLowerCase())));
  $effect(() => {
    if (leveling && forcedFree.length === 1) levelFeat = forcedFree[0];
  });

  // Taking a second class (rules "dualclass", an option's): costs all XP, then its first level is gained at once.
  let dualTo = $state('');
  let dualOptions = $derived(dualChoices(c.rules, c.data));
  function takeSecond() {
    if (!dualTo) return;
    startSecondClass(c.data, dualTo);
    app.persist();
    dualTo = '';
    leveling = true;
  }

  function addXp(delta: number) {
    c.data.class.xp = Math.max(0, c.data.class.xp + delta);
    app.persist();
  }

  function doLevelUp() {
    const g = gain;
    const entry = levelUp(c.data, { training: levelTraining, feat: levelFeat, track });
    app.persist();
    const trained = c.rules.skills.find((t) => entry[t.id] === 1);
    const what = g.tracks.second ? `${c.rules.getClass(g.id).name} level ${g.classLevel}` : `Level ${g.level}`;
    app.notify(`${what}! +${entry.hp} HP${trained ? `, trained ${trained.name}` : ''}`);
    leveling = false;
    levelTraining = undefined;
    levelFeat = '';
    onleveled?.();
  }
</script>

<div class="row xp">
  <span class="small muted">XP</span>
  <button onclick={() => addXp(-1)} aria-label="Remove experience">−</button>
  <strong>{c.xp} / {toNext}</strong>
  <button onclick={() => addXp(1)} aria-label="Add experience">+</button>
  {#if (owed || (c.xp >= toNext && gain.classLevel <= (c.rules.mechanics.maxLevel ?? Infinity))) && !leveling}
    <button class="primary" onclick={() => (leveling = true)}>Level up</button>
  {/if}
</div>
{#if dualOptions.length && !leveling}
  <div class="row dual">
    <select bind:value={dualTo} aria-label={c.rules.dualclass?.label ?? 'Second class'}>
      <option value="">{c.rules.dualclass?.label ?? 'Second class'}…</option>
      {#each dualOptions as id}<option value={id}>{c.rules.getClass(id).name}</option>{/each}
    </select>
    <button disabled={!dualTo} title={c.rules.dualclass?.about ?? 'Costs all your current experience.'} onclick={takeSecond}>Take it (costs all XP)</button>
  </div>
{/if}
{#if leveling}
  <div class="levelup">
    {#if gain.choose}
      <select bind:value={track} aria-label="Class to train">
        <option value="base">{c.rules.getClass(gain.tracks.base).name}</option>
        <option value="second">{c.rules.getClass(gain.tracks.second!).name}</option>
      </select>
    {/if}
    <p class="small">{gain.tracks.second ? `${gaining.name} level ${gain.classLevel}` : `Level ${gain.level}`}: {steps.flatMap((s) => (s.do === 'say' ? [s.label] : s.do === 'hp' ? [`${s.label} (${hitDieLabel(c)}).`] : [])).join(' ')}</p>
    {#if trainStep}
      <select bind:value={levelTraining}>
        <option value={undefined}>{trainStep.label}…</option>
        {#each c.rules.trainableAt(gaining, gain.classLevel).filter((t) => c.talents[t] > 2) as t}<option value={t}>{c.rules.skills.find((x) => x.id === t)!.name}</option>{/each}
      </select>
    {/if}
    {#if schedule.length}
      <p class="small">{steps.find((s) => s.do === 'schedule')?.label} {[...new Set(schedule)].map((t) => {
        const times = schedule.filter((x) => x === t).length;
        return `${c.rules.skills.find((x) => x.id === t)!.name}${times > 1 ? ' twice' : ''}`;
      }).join(' and ')}.</p>
    {/if}
    {#if forced?.length}
      <select bind:value={levelFeat} aria-label={featStep?.label ?? 'Feat'}>
        {#if forcedFree.length > 1}<option value="">{featStep?.label ?? 'Feat'}…</option>{/if}
        {#each forcedFree as f}<option value={f}>{f}</option>{/each}
      </select>
    {:else if featStep}
      <input bind:value={levelFeat} list="level-feats" placeholder="{featStep.label} chosen" aria-label={featStep.label} />
      {#if cls.feats}<datalist id="level-feats">{#each freeFeats as f}<option value={f}></option>{/each}</datalist>{/if}
      {#if featTaken}<p class="small failure">You already have {levelFeat.trim()}.</p>{/if}
    {:else}
      <input bind:value={levelFeat} placeholder="Other choice to note (optional)" aria-label="Level-up note" />
    {/if}
    <div class="row">
      <button class="primary" disabled={(!!trainStep && !levelTraining) || featTaken || (!!forced?.length && !levelFeat)} onclick={doLevelUp}>Roll HP and level up</button>
      <button class="ghost" onclick={() => (leveling = false)}>Cancel</button>
    </div>
  </div>
{/if}

<style>
  .xp { margin-top: 0.6rem; }
  .xp button:not(.primary) { min-width: 40px; padding: 0.3rem; }
  .levelup { margin-top: 0.6rem; border-top: 1px dashed var(--line); padding-top: 0.6rem; display: flex; flex-direction: column; gap: 0.5rem; }
  .levelup p { margin: 0; }
  .dual { margin-top: 0.4rem; }
</style>
