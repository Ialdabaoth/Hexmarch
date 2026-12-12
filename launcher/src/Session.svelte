<script lang="ts">
  // Start Session and End Session (Heph 2026-12-12: "Start Session" and "End Session" should be Hexmarch buttons).
  // Opened as ?session=<campaign id>&party=<id>, from the Session button by a campaign here, or the Companion and the
  // Atlas. Each button runs the ruleset's hook (session.onstart, session.onfinish) when it has one; a hook's choose
  // step ("Did they return home?") is asked here first. Ending a session keeps its record on this device and offers
  // Publish, so players get the new state.
  import { addHistory, idbGet, idbSet, playFor, publishAgain, savedCampaign, type SavedCampaign } from '../../engine';
  import { ON_FINISH, ON_START, SessionError, finishSession, readSessionRecords, sessionNumber, sessionOpen, startSession, type SessionParty, type SessionRecord } from '../../engine/session';
  import { hasProcedure, procedureChoices, proceduresFor, runProcedure, type ProcedureEntry, type ProcedureLib } from '../../engine/procedures';

  let { campaignKey, party: askedParty = '' }: { campaignKey: string; party?: string } = $props();

  type Party = SessionParty;

  let record = $state<SavedCampaign | null>(null);
  let loaded = $state(false);
  let play = $state<Record<string, unknown>>({});
  let records = $state<SessionRecord[]>([]);
  let partyId = $state('');
  let error = $state('');
  let said = $state('');
  let busy = $state(false);
  let recap = $state('');
  let finished = $state<SessionRecord | null>(null);

  const parties = $derived((Array.isArray(play.parties) ? play.parties : []).filter((p): p is Party => !!p && typeof (p as Party).id === 'string'));
  const party = $derived(parties.find((p) => p.id === partyId) ?? null);
  const title = $derived(String(record?.manifest.title ?? campaignKey));
  const ruleset = $derived(record?.ruleset || String((play.rules as { ruleset?: string } | null)?.ruleset ?? ''));
  // the ruleset's hooks; a module's override comes with the module layer (EVENTS_FORMAT.md "Session hooks")
  const lib = $derived<ProcedureLib | null>(ruleset ? proceduresFor(ruleset) : null);
  const hookName = $derived(sessionOpen(party) ? ON_FINISH : ON_START);
  const hasHook = $derived(!!lib && hasProcedure(lib, hookName));
  const choices = $derived(lib && hasHook ? procedureChoices(lib, hookName) : null);
  let chosen = $state<number | ''>('');
  const began = (id: string) => `session-began:${campaignKey}:${id}`;

  async function load() {
    record = await savedCampaign(campaignKey);
    play = ((await playFor(campaignKey)).state ?? {}) as Record<string, unknown>;
    records = readSessionRecords(await idbGet(`sessions:${campaignKey}`));
    if (!partyId) partyId = parties.some((p) => p.id === askedParty) ? askedParty : parties.some((p) => p.id === play.active) ? String(play.active) : parties[0]?.id ?? '';
    loaded = true;
  }
  $effect(() => {
    void campaignKey;
    load().catch((e) => { error = (e as Error).message; loaded = true; });
  });
  $effect(() => { void hookName; void partyId; chosen = ''; });

  function runHook(): ProcedureEntry | null {
    if (!lib || !hasHook) return null;
    return runProcedure(lib, hookName, undefined, {}, choices && chosen !== '' ? { [choices.as]: Number(chosen) } : undefined);
  }

  // The play state is written where the Companion and the Atlas read it, one revision on.
  async function save(next: Record<string, unknown>) {
    await idbSet(`state:${campaignKey}`, next);
    play = next;
  }

  async function start() {
    if (!party) return;
    busy = true; error = ''; said = ''; finished = null;
    try {
      const hook = runHook();
      const next = startSession(play, party.id, hook);
      await save(next);
      const n = sessionNumber(party);
      await idbSet(began(party.id), new Date().toISOString());
      await addHistory(campaignKey, { kind: 'play', at: new Date().toISOString(), text: `${party.name || party.id} session ${n} began.` });
      said = `Session ${n} has started for ${party.name || party.id}.` + (hook?.warnings.length ? ` ${hook.warnings.join(' ')}` : '');
    } catch (e) {
      error = e instanceof SessionError ? e.message : (e as Error).message || String(e);
    }
    busy = false;
  }

  async function finish() {
    if (!party) return;
    busy = true; error = ''; said = '';
    try {
      const hook = runHook();
      const at = (await idbGet(began(party.id))) as string | undefined;
      const out = finishSession(play, campaignKey, party.id, hook, { began: typeof at === 'string' ? at : undefined, recap });
      await save(out.state);
      records = [...records, out.record];
      await idbSet(`sessions:${campaignKey}`, records);
      await idbSet(began(party.id), null);
      await addHistory(campaignKey, { kind: 'play', at: out.record.ended, text: `${out.record.partyName} session ${out.record.number} finished.` });
      finished = out.record;
      recap = '';
      said = `Session ${out.record.number} has ended for ${out.record.partyName}.` + (hook?.warnings.length ? ` ${hook.warnings.join(' ')}` : '');
    } catch (e) {
      error = e instanceof SessionError ? e.message : (e as Error).message || String(e);
    }
    busy = false;
  }

  let publishing = $state(false);
  async function publish() {
    publishing = true; error = '';
    const r = await publishAgain(campaignKey);
    if (r.ok) said = `Published: players get revision ${r.revision}.`;
    else error = r.error;
    publishing = false;
  }

  const lines = (e: Record<string, unknown>) => (Array.isArray(e.text) ? (e.text as string[]) : []).join(' ');
  const log = $derived(((party?.log ?? []) as Record<string, unknown>[]).filter((e) => e && typeof e === 'object'));
  const past = $derived(records.filter((r) => r.party === partyId).slice(-5).reverse());
</script>

<section>
  <h2><button type="button" class="tip" data-tip="A session is one sitting at the table. Starting and ending it runs whatever your rules account for then (experience, loot, upkeep); the rules decide what that is.">Session</button>{#if record || loaded}<span class="small muted" style="margin-left:.4em">{title}</span>{/if}</h2>
  {#if !loaded}
    <p class="small muted">Looking…</p>
  {:else if !parties.length}
    <p class="small">Sessions are played by a party. Make one in the Atlas (Party › New party…), then come back.</p>
  {:else}
    <div class="row">
      <label class="field">Party
        <select bind:value={partyId}>{#each parties as p (p.id)}<option value={p.id}>{p.name || p.id}</option>{/each}</select>
      </label>
    </div>
    {#if party}
      <p class="small">
        {#if sessionOpen(party)}Session {sessionNumber(party)} is in play.{:else if sessionNumber(party)}Session {sessionNumber(party)} has ended.{:else}No session played yet.{/if}
        {#if ruleset && !hasHook}<button type="button" class="tip muted" data-tip={`Your rules (${ruleset}) do nothing at ${hookName}; the button only ${sessionOpen(party) ? 'ends' : 'starts'} the session.`}>(no rules steps)</button>{/if}
      </p>
      {#if choices}
        <label class="field">{choices.as}
          <select bind:value={chosen}>
            <option value="">Roll it</option>
            {#each choices.options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
          </select>
        </label>
      {/if}
      {#if sessionOpen(party)}
        <label class="field"><button type="button" class="tip" data-tip="Your own words for the session's record, such as a recap for your players. Leave it empty if you like.">For the record</button>
          <input type="text" bind:value={recap} placeholder="Optional" />
        </label>
        <button disabled={busy} onclick={finish} title="Runs your rules' end-of-session steps, keeps this session's Events log as its record, and starts the next session's log empty">End Session {sessionNumber(party)}</button>
      {:else}
        <button disabled={busy} onclick={start} title="Runs your rules' start-of-session steps and starts a fresh Events log">Start Session {sessionNumber(party) + 1}</button>
      {/if}
      {#if finished && record?.published}
        <button class="quiet" disabled={publishing} onclick={publish} title="Publishes the campaign as it stands on this device, so players get what the session changed">{publishing ? 'Publishing…' : `Publish session ${finished.number}`}</button>
      {:else if finished}
        <a class="button quiet" href="?deploy={encodeURIComponent(campaignKey)}" title="The campaign was never published from this device">Deploy and publish</a>
      {/if}

      <h3>Events log{#if sessionOpen(party)}, session {sessionNumber(party)}{/if}</h3>
      {#if log.length}
        <ul class="list small">{#each log as e, i (i)}<li><b>{String(e.proc ?? '')}</b> {lines(e)}</li>{/each}</ul>
      {:else}
        <p class="small muted">Nothing logged{sessionOpen(party) ? ' yet' : ''}.</p>
      {/if}
      {#if past.length}
        <details class="small"><summary>Past sessions on this device ({records.filter((r) => r.party === partyId).length})</summary>
          <ul>{#each past as r (r.number)}<li>Session {r.number}, ended {new Date(r.ended).toLocaleString()}: {r.log.length} entries{#if r.recap}. {r.recap}{/if}</li>{/each}</ul>
        </details>
      {/if}
    {/if}
  {/if}
  {#if said}<p class="small" role="status">{said}</p>{/if}
  {#if error}<p class="bad small" role="status">{error}</p>{/if}
</section>
