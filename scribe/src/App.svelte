<script lang="ts">
  import { untrack } from 'svelte';
  import { ROOTS, RULES_MANIFESTS, optionChoices, optionStatus, settleOptions, type RootChoice } from './lib/rules';
  import { loadSite, type SiteModule } from './lib/data';
  import { buildCampaign, describeProblem, startsOf, type Built, type Choices } from './lib/campaign';
  import { addNote, applyUpdate, campaignHistory, type HistoryEntry, backUrl, campaignMessage, playFor, publishAgain, publishedMessage, type PublishResult, savePlayState, saveOnDevice, savedCampaign, type SavedCampaign, type UpdateResult } from './lib/device';
  import { applyAtlas, atlasEvent, type State } from './lib/parties';
  import { handOff, messageLink, takeHandOffs, readMessageHash } from '../../engine';

  const VERSION = __SCRIBE_VERSION__;
  const params = new URLSearchParams(location.search);
  const DRAFT = 'hexmarch-scribe-draft';

  interface Draft {
    title: string;
    root: string; // "<module>/<option>"
    options: string[]; // optional rules: option modules that extend the root's module
    modules: string[];
  }
  const blank: Draft = { title: '', root: '', options: [], modules: [] };
  function loadDraft(): Draft {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT) ?? 'null');
      return d ? { title: String(d.title ?? ''), root: String(d.root ?? ''), options: Array.isArray(d.options) ? d.options : [], modules: Array.isArray(d.modules) ? d.modules : [] } : structuredClone(blank);
    } catch {
      return structuredClone(blank);
    }
  }

  let draft = $state<Draft>(loadDraft());
  let siteUrl = $state(params.get('site') || __DATA_URL__);
  let site = $state<SiteModule[]>([]);
  let siteError = $state('');
  let loading = $state(false);
  let built = $state<Built | null>(null);

  const rootKey = (r: RootChoice) => `${r.module}/${r.option}`;
  const root = $derived(ROOTS.find((r) => rootKey(r) === draft.root) ?? null);
  const picked = $derived(site.filter((m) => draft.modules.includes(m.id)));
  // Optional rules (Heph 2026-12-09): every option module that extends the picked core is a checkbox.
  const offered = $derived(root ? optionChoices(RULES_MANIFESTS, root) : []);
  $effect(() => {
    const keep = settleOptions(draft.options, root, offered);
    if (keep.length !== untrack(() => draft.options.length)) draft.options = keep;
  });
  function toggleOption(id: string) {
    draft.options = settleOptions(draft.options.includes(id) ? draft.options.filter((o) => o !== id) : [...draft.options, id], root, offered);
  }

  async function refresh() {
    if (!siteUrl) return;
    loading = true;
    siteError = '';
    try {
      site = await loadSite(siteUrl);
      if (!site.length) siteError = 'That site lists no modules Scribe can read.';
    } catch (e) {
      siteError = (e as Error).message;
      site = [];
    }
    loading = false;
  }
  refresh();

  $effect(() => {
    try {
      localStorage.setItem(DRAFT, JSON.stringify(draft));
    } catch {
      // private window: the draft just isn't kept
    }
  });

  $effect(() => {
    const d = $state.snapshot(draft);
    if (!root || !d.modules.length) {
      built = null;
      return;
    }
    const choices: Choices = { title: d.title, root, options: offered.filter((o) => d.options.includes(o.id)), modules: d.modules };
    buildCampaign(choices, $state.snapshot(site) as SiteModule[], RULES_MANIFESTS).then((b) => (built = b));
  });

  function toggle(id: string) {
    draft.modules = draft.modules.includes(id) ? draft.modules.filter((m) => m !== id) : [...draft.modules, id];
  }

  function download(name: string, data: unknown) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1) + '\n'], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Preview in Atlas opens the first picked module at its first start's place, when it has one.
  const startSite = $derived.by(() => {
    if (!built || !picked.length) return null;
    const m = picked[0];
    const first = startsOf(m)[0];
    const name = first?.site ?? '';
    // a start may name its exact hex (starts[].hex, SCRIBE.md section 2): the Atlas opens there, not on the site
    const hex = String((first as { hex?: unknown } | undefined)?.hex ?? '').replace(/^#/, '');
    return { module: m.id, slug: m.sites.find((x) => x.name === name)?.slug ?? '', hex: /^[a-z]+(:[0-9A-Za-z]{4})*$/.test(hex) ? hex : '' };
  });

  // Step 7: save the campaign on this device and open it in the Companion (by link) or the Atlas.
  let saveError = $state('');
  let savedAs = $state('');
  let wroteState = false;
  async function save(): Promise<string | null> {
    if (!built || !root || built.problems.length) return null;
    saveError = '';
    const title = String(built.manifest.title);
    try {
      const saved = await saveOnDevice($state.snapshot(built) as Built, root, siteUrl, (rev) =>
        confirm(`This device already has play for “${title}” (state revision ${rev}): where the party is, the clock and what it has found. Start it again from scratch (no parties yet)?\n\nOK starts again; Cancel keeps the play and saves only the campaign.`)
      );
      wroteState = saved.wroteState;
      savedAs = saved.link;
      record = await savedCampaign(saved.link.replace(/^scribe:/, ''));
      return savedAs;
    } catch (e) {
      saveError = `Scribe couldn't save on this device: ${(e as Error).message || e}. A private window may not allow it; download the files instead.`;
      return null;
    }
  }
  let building = $state(false);
  async function build() {
    building = true;
    await save();
    setAtlasOpen(true); // Build Campaign opens the Atlas, even if it was folded last time
    building = false;
  }

  // Deploying (hosting, Publish, Discord) moved to Hexmarch, the apps' front page (Heph 2026-12-11: "Scribe builds,
  // Hexmarch deploys"). Scribe keeps the saved record, for auto-publish after the first publish there.
  let record = $state<SavedCampaign | null>(null);
  // History (Heph 2026-12-11): shown once there is a campaign file, just before Build; read again after every save
  // and publish, which is when it grows.
  let past = $state<HistoryEntry[]>([]);
  $effect(() => {
    const r = record;
    if (!r) {
      past = [];
      return;
    }
    void r.saved; // a new record object after every save and publish
    void r.published?.revision;
    void historyTick;
    campaignHistory(r.id).then((h) => (past = h)).catch(() => (past = []));
  });
  // History in blocks, oldest first, as Heph laid it out: each publish closes a block.
  const blocks = $derived.by(() => {
    const out: HistoryEntry[][] = [[]];
    for (const h of past) {
      out[out.length - 1].push(h);
      if (h.kind === 'published') out.push([]);
    }
    return out.filter((b) => b.length);
  });
  let note = $state('');
  let historyTick = $state(0);
  async function saveNote() {
    if (!record || !note.trim()) return;
    await addNote(record.id, note);
    note = '';
    historyTick++;
  }
  const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const campaignKey = $derived(built ? String(built.manifest.id) : '');
  $effect(() => {
    const id = campaignKey;
    void savedAs; // read the record again after every save
    if (!id) return;
    savedCampaign(id).then((r) => (record = r)).catch(() => (record = null));
  });
  // Deploy in Hexmarch: the front page opens on this campaign's hosting and Discord steps.
  const deployUrl = $derived(new URL(`../?deploy=${encodeURIComponent(campaignKey)}`, location.href).href);

  // Auto-publish (Heph 2026-11-10: Scribe is the only publisher, and the referee shouldn't bounce back and forth). The
  // first publish stays the Publish button; after it, parties made, moved or picked in the embedded Atlas are published
  // a few seconds later, and an invitation waits for any publish still pending, so the player joins a campaign that
  // already has their party.
  const AUTO_DELAY = 3000;
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let autoRun: Promise<PublishResult> | null = null;
  let autoStatus = $state<'publishing' | PublishResult | null>(null);
  function schedulePublish() {
    if (!record?.published) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => void publishNow(), AUTO_DELAY);
  }
  async function runPublish(id: string): Promise<PublishResult> {
    autoStatus = 'publishing';
    const r = await publishAgain(id);
    autoStatus = r;
    if (id === campaignKey) record = await savedCampaign(id);
    return r;
  }
  // Runs a pending auto-publish now, or waits for one under way; false when that publish failed.
  async function publishNow(): Promise<boolean> {
    if (autoTimer !== undefined) {
      clearTimeout(autoTimer);
      autoTimer = undefined;
      const before = autoRun;
      autoRun = (async () => (await before, runPublish(campaignKey)))().finally(() => (autoRun = null));
    }
    const r = autoRun ? await autoRun : null;
    return !r || r.ok;
  }

  // Links to another app go to that app, never into this window (Heph 2026-11-10: the Companion opened as a page of
  // Scribe). engine/handoff.ts: an open window of that app takes it, or a new window opens; when the browser blocks
  // that (no tap to open it from), the link waits here as a button.
  const SITE = new URL('../', location.href).href;
  if (window.top === window) takeHandOffs('./', SITE);
  let handoff = $state<{ url: string; app: string; taken: boolean } | null>(null);
  async function go(url: string, app: string) {
    const r = await handOff(url, SITE);
    handoff = r === 'opened' ? null : { url, app, taken: r === 'taken' };
  }

  // Update in Scribe (Companion -> Scribe, a link to scribe/#m=...): play to publish from.
  let received = $state<UpdateResult | null>(null);
  let receiveError = $state('');
  (async () => {
    try {
      const e = await readMessageHash(location.hash);
      if (!e) return;
      received = await applyUpdate(e);
      history.replaceState(null, '', location.pathname + location.search);
      // Scribe is the only publisher: an Update from the Companion is published straight away (after the first
      // Publish), then the Companion gets the answer at its back address.
      const rec = await savedCampaign(e.campaign);
      const result: PublishResult =
        received.status === 'applied' ? await runPublish(e.campaign)
        : rec?.published ? { ok: true, revision: rec.published.revision, at: rec.published.at }
        : { ok: false, firstPublish: true, error: 'Publish the campaign once in Scribe first.' };
      autoStatus = result;
      // back (the Companion, or the Atlas on its way to an invitation): return there with a 'published' answer,
      // whatever happened; only on this site.
      const back = backUrl(e.body.back, location.href);
      if (back) await go(await messageLink(back, publishedMessage(e.campaign, e.id, result)), /\/atlas\//.test(back) ? 'the Atlas' : 'the Companion');
    } catch (e) {
      receiveError = `Scribe couldn't read that link: ${(e as Error).message || e}`;
    }
  })();

  // Built = this device holds the campaign exactly as the page shows it now (Heph 2026-11-10: Build Campaign first,
  // then Open in the Companion or the Atlas). Changing the campaign after building asks for another build.
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const isBuilt = $derived(!!built && !!record && same(record.manifest, $state.snapshot(built.manifest)) && same(record.lock, $state.snapshot(built.lock)));

  // The Atlas loads as soon as the campaign is built (Heph 2026-11-10: no Preview in Atlas button), and again after
  // each new build; changing the campaign after building takes it away until the next build.
  $effect(() => {
    if (isBuilt && startSite) {
      const id = campaignKey;
      untrack(() => {
        if (!atlasShown) playFor(id).then((p) => ((play = p.state as State), (atlasShown = true)));
      });
    } else atlasShown = false;
  });

  // An invitation, from the embedded Atlas's party builder (Heph 2026-11-10: Scribe sets up the campaign and hands it to
  // the Atlas; the Atlas builds the party; the party builder hands to the Companion per invite, so there is no Preview
  // in Companion button). Apps talk by links: the Companion gets the campaign, Scribe's play state with that party
  // active, and `invite: {party}` so it opens Invite a player for that party.
  async function invite(party: string) {
    if (!(await publishNow())) return; // shown above the Atlas; the player would join a campaign without their party
    const rec = built && (await savedCampaign(String(built.manifest.id)));
    if (!rec || !play) return;
    const state = applyAtlas($state.snapshot(play) as State, { event: 'active', module: '', party }, siteUrl);
    await go(await messageLink(new URL('companion/', SITE).href, campaignMessage(rec, state, { party })), 'the Companion');
  }

  // Preview in Atlas (Heph 2026-11-10): the Atlas embedded here, as in the Companion's Campaign › Maps, in a header
  // that folds (open or closed is remembered on this device). Scribe is its host: it hands the Atlas the play state
  // and the lockfile (whose starts the party creator offers) and applies the parties made, moved or picked there to
  // its own copy, which Publish reads. A folded Atlas stays loaded, so its messages keep coming.
  const ATLAS_OPEN = 'hexmarch-scribe-atlas-open';
  let atlasShown = $state(false);
  let atlasOpen = $state(true);
  try {
    atlasOpen = localStorage.getItem(ATLAS_OPEN) !== '0';
  } catch {
    // storage blocked: start open
  }
  function setAtlasOpen(open: boolean) {
    atlasOpen = open;
    try {
      localStorage.setItem(ATLAS_OPEN, open ? '1' : '0');
    } catch {
      // not kept
    }
  }
  let play = $state<State | null>(null);
  let frame = $state<HTMLIFrameElement>();
  const atlasSrc = $derived(
    startSite ? `../atlas/?module=${encodeURIComponent(startSite.module)}&site=${encodeURIComponent(siteUrl)}${startSite.hex ? `#${startSite.hex}` : startSite.slug ? `#site:${startSite.slug}` : ''}` : ''
  );
  const postAtlas = (msg: object) => frame?.contentWindow?.postMessage({ type: 'hexmarch-atlas', ...msg }, '*');
  function sendAtlas() {
    if (play) postAtlas({ state: $state.snapshot(play) });
    if (built) postAtlas({ lock: $state.snapshot(built.lock) });
    // the party builder's Invite button sends {event:'invite'} only when its host offers it
    postAtlas({ hostActions: ['invite'], ...(record?.services?.pointer ? { campaign: record.services.pointer } : {}) });
  }
  // The Atlas may still be loading its map when the frame loads, so both go again when it first reports its view.
  let greeted = false;
  function onAtlasLoad() {
    greeted = false;
    sendAtlas();
  }
  async function onAtlasMessage(e: MessageEvent) {
    if (!frame || e.source !== frame.contentWindow || !play) return;
    const ev = atlasEvent(e.data);
    if (!ev) return;
    if (ev.event === 'invite') return invite(ev.party);
    if (ev.event === 'view') {
      if (!greeted) {
        greeted = true;
        sendAtlas();
      }
      return;
    }
    const next = applyAtlas($state.snapshot(play) as State, ev, siteUrl);
    if (next.revision === play.revision) return;
    play = next;
    await savePlayState(campaignKey, next);
    postAtlas({ state: next });
    schedulePublish();
  }
</script>

<svelte:window onmessage={onAtlasMessage} />

<main>
  <header>
    <img src="icon.svg" alt="" />
    <div>
      <h1>⬢ Scribe</h1>
      <div class="small muted">New campaign · {__SITE_NAME__} Scribe {VERSION}</div>
    </div>
  </header>

  {#if received}
    <section class="small">
      {#if received.status === 'applied'}Received play for “{received.title ?? received.campaign}” from the Companion (state revision {received.revision}).
        {#if autoStatus === 'publishing'} Publishing…{:else if autoStatus?.ok} Published (revision {autoStatus.revision}).{:else if autoStatus} {autoStatus.error}{/if}
      {:else if received.status === 'older'}That link holds older play for “{received.title ?? received.campaign}” (revision {received.revision}) than Scribe already has, so Scribe kept what it has.
      {:else}Scribe already has the play in that link.{/if}
      {#if !received.title} Scribe hasn't saved this campaign on this device; open it in Scribe to publish.{/if}
    </section>
  {/if}
  {#if receiveError}<p class="bad">{receiveError}</p>{/if}
  {#if handoff}
    <p class="handoff small">
      {#if handoff.taken}Sent to {handoff.app}, open in another window.{/if}
      <a class="button" href={handoff.url} target="_blank" rel="noopener" onclick={() => (handoff = null)}>Open {handoff.app}</a>
    </p>
  {/if}

  <section>
    <h2>Campaign</h2>
    <input type="text" bind:value={draft.title} placeholder="Kells, 1422" />
    <h3><button type="button" class="tip" data-tip="A campaign plays one set of core rules. Everything else is added on top.">Core Rules</button></h3>
    {#each ROOTS as r (rootKey(r))}
      <label class="opt">
        <input type="radio" name="root" value={rootKey(r)} bind:group={draft.root} />
        <span><strong>{r.title}</strong> <span class="small muted">{r.module} {r.version}</span></span>
      </label>
    {/each}
    {#if offered.length}
      <h3><button type="button" class="tip" data-tip="Optional rules change the core rules for this campaign. Hover over one to see what it needs and what it can't be used with.">Optional Rules</button></h3>
      {#each offered as o (o.id)}
        {@const on = draft.options.includes(o.id)}
        {@const st = optionStatus(o, draft.options, root!, offered)}
        <label class="opt" class:greyed={!on && st.blocked}>
          <input type="checkbox" checked={on} disabled={!on && st.blocked} onchange={() => toggleOption(o.id)} />
          <span>
            {#if st.requires.length || st.conflicts.length}
              <span class="tip" tabindex="0" role="button"><strong>{o.title}</strong><span class="tip-body lines">
                {#each st.requires as l}<span class={l.met ? 'met' : 'unmet'}>requires: {l.title}{l.range === '*' ? '' : ` ${l.range}`}</span>{/each}
                {#each st.conflicts as l}<span class={l.met ? 'met' : 'unmet'}>conflicts: {l.title}{l.range === '*' ? '' : ` ${l.range}`}</span>{/each}
              </span></span>
            {:else}<strong>{o.title}</strong>{/if}
            <span class="small muted">{o.id} {o.version}</span>
          </span>
        </label>
      {/each}
    {/if}
  </section>

  {#if root}
  <section>
    <h2>Modules</h2>
    {#if loading}
      <p class="muted">Reading the modules…</p>
    {:else if siteError}
      <p class="bad">{siteError}</p>
    {/if}
    {#each site as m (m.id)}
      <label class="opt">
        <input type="checkbox" checked={draft.modules.includes(m.id)} onchange={() => toggle(m.id)} />
        <span>
          <strong>{m.title}</strong> <span class="small muted">{m.version}</span>
          {#if m.books.length}<br /><span class="small muted">{m.books.map((b) => `${b.id} ${b.title}`).join(' · ')}</span>{/if}
        </span>
      </label>
      {#if startsOf(m).length}
        <details class="starts">
          <summary>Show Player Start Locations</summary>
          <ul>
            {#each startsOf(m) as st (st.id)}
              <li><strong>{st.title ?? st.id}</strong>
                <span class="small muted">{[st.site, st.date, st.levels ? `levels ${st.levels[0]}–${st.levels[1]}` : '', st.uses?.length ? `plays ${st.uses.join(', ')}` : ''].filter(Boolean).join(' · ')}</span></li>
            {/each}
          </ul>
        </details>
      {/if}
    {/each}
    <details class="small">
      <summary class="muted">Modules from another site</summary>
      <div class="row">
        <input type="url" bind:value={siteUrl} />
        <button class="quiet" onclick={refresh}>Read</button>
      </div>
    </details>
  </section>

  {/if}

  {#if record}
    <section>
      <h2><button type="button" class="tip" data-tip="What has happened in this campaign, as this device has seen it: who joined, sessions, moves, deaths, changed characters, your notes, and each publish, which closes a block.">History</button></h2>
      {#if past.length}
        {#each blocks as b}
          <ul class="history small">
            {#each b as h}
              <li title={when(h.at)}>
                {#if h.kind === 'published'}Published revision {h.revision}.
                {:else if h.kind === 'play'}{h.text}
                {:else if h.kind === 'note'}<strong>Referee:</strong> {h.text}
                {:else}
                  {h.added.length === h.modules.length ? 'Campaign built' : 'Campaign built again'}{h.restarted ? ', play started again' : ''}.
                  {#if h.added.length && h.added.length !== h.modules.length}Added {h.added.join(', ')}.{/if}
                  {#if h.removed.length}Removed {h.removed.join(', ')}.{/if}
                  {#if h.changed.length}Updated {h.changed.join(', ')}.{/if}
                  {#if h.added.length === h.modules.length}<span class="muted">{h.modules.join(' · ')}</span>{/if}
                {/if}
                <span class="muted when">{when(h.at)}</span>
              </li>
            {/each}
          </ul>
        {/each}
      {:else}
        <p class="small muted">Built {when(record.saved)}{record.published ? `; published revision ${record.published.revision}, ${when(record.published.at)}` : ''}. Scribe records what happens from now on.</p>
      {/if}
      <div class="row note">
        <input type="text" bind:value={note} placeholder="Add a note" aria-label="Referee note" onkeydown={(e) => e.key === 'Enter' && saveNote()} />
        <button class="quiet" disabled={!note.trim()} onclick={saveNote}>Add</button>
      </div>
    </section>
  {/if}

  {#if built}
    <section>
      <h2><button type="button" class="tip" data-tip="This will create the campaign files for a new campaign from the modules you have chosen. The Companion, Atlas, and Scribe tools will all read from the campaign files on this device.">Build</button></h2>
      {#if built.problems.length}
        <p class="bad">Scribe can't settle the modules yet:</p>
        <ul class="problems">{#each built.problems as p}<li>{describeProblem(p)}</li>{/each}</ul>
      {:else}
        <p class="small muted">{built.lock.modules.map((m) => `${m.id} ${m.version}`).join(' · ')}</p>
      {/if}
      <button disabled={!!built.problems.length || building} onclick={build}>{building ? 'Building…' : 'Build Campaign'}</button>
      {#if saveError}<p class="bad">{saveError}</p>{/if}
      {#if !isBuilt && record}
        <p class="small muted">The campaign has changed since you built it. Build it again to open or publish it.</p>
      {/if}
      {#if isBuilt}
      <details class="files">
        <summary><span class="tip" data-tip="Keep these three files together to back up the campaign or move it to another device.">Campaign Files</span></summary>
        <ul>
          <li><a href="#module.json" onclick={(e) => (e.preventDefault(), download('module.json', built!.manifest))}>module.json</a></li>
          <li><a href="#campaign.lock.json" onclick={(e) => (e.preventDefault(), download('campaign.lock.json', built!.lock))}>campaign.lock.json</a></li>
          <li><a href="#state.json" onclick={(e) => (e.preventDefault(), download('state.json', built!.state))}>state.json</a></li>
        </ul>
      </details>
      {/if}
    </section>
  {/if}

  {#if built && isBuilt}
    <section>
      {#if atlasShown && atlasSrc}
        {#if autoStatus === 'publishing'}<p class="small muted">Publishing…</p>
        {:else if autoStatus?.ok}<p class="small muted">Published (revision {autoStatus.revision}).</p>
        {:else if autoStatus}<p class="bad">{autoStatus.error}</p>{/if}
        <details class="atlas" open={atlasOpen} ontoggle={(e) => setAtlasOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>Atlas <span class="small muted">{picked[0]?.title}</span></summary>
          <div class="frame"><iframe bind:this={frame} src={atlasSrc} title="Atlas preview" onload={onAtlasLoad}></iframe></div>
        </details>
      {/if}
    </section>
  {/if}

  {#if built && !built.problems.length && isBuilt}
    <section>
      <h2><button type="button" class="tip" data-tip="Where the campaign's files are hosted, Publish, and where players' requests and rolls go. Scribe builds the campaign; Hexmarch, the apps' front page, deploys it.">Deploy</button></h2>
      {#if record?.published}
        <p class="small muted">Published (revision {record.published.revision}, {new Date(record.published.at).toLocaleString()}). Parties made here are published again by themselves.</p>
      {:else}
        <p class="small muted">Players can't join until the campaign is published.</p>
      {/if}
      <button onclick={() => go(deployUrl, 'Hexmarch')}>Deploy in Hexmarch</button>
    </section>
  {/if}

  <footer class="small muted"><a href="../">Launcher</a><a href="../companion/">Companion</a><a href="../atlas/">Atlas</a></footer>
</main>
