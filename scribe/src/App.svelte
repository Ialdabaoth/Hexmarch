<script lang="ts">
  import { untrack } from 'svelte';
  import { ROOTS, RULES_MANIFESTS, optionChoices, optionStatus, settleOptions, type RootChoice } from './lib/rules';
  import { loadSite, type SiteModule } from './lib/data';
  import { buildCampaign, describeProblem, startsOf, type Built, type Choices } from './lib/campaign';
  import { addNote, applyUpdate, backUrl, campaignHistory, type HistoryEntry, campaignMessage, idbGet, idbSet, playFor, publishAgain, publishedMessage, type PublishResult, publishOnDevice, savePlayState, publishSecret, saveOnDevice, savePublishSecret, savedCampaign, secretFor, testUpload, type SavedCampaign, type UpdateResult } from './lib/device';
  import { applyAtlas, atlasEvent, type State } from './lib/parties';
  import { isWebhook, pingChoice, pingFrom, testPost, type PingKind } from './lib/discord';
  import type { UploadCheck, UploadReport } from '../../engine';
  import { BACKLOG_SCRIPT, BACKLOG_URLS, BOT_TOKENS, backlogUrls, botAppId, botTokens, inviteLink as botInviteLink, isBacklogUrl, readBacklog, testBot, webhookInfo, withBacklogUrl, withBotToken, type GatewayStatus } from '../../engine';
  import { TABLE_SERVER, readTableHash, tableChannels, tableCheck, tableServer, tableSetupLink, tableWebhook, type TableChannel, type TableDiscord, type TableGithub, type TableServer } from '../../engine';
  import { appsScriptCode, appsScriptStore, githubStore, gitlabStore, handOff, messageLink, takeHandOffs, newKey, readMessageHash, servicesFor, staticServices, upload, type Services, type StoreKind } from '../../engine';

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

  // Steps 8 and 9: Services and Publish (SCRIBE.md section 5).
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
  let folder = $state('');
  let postUrl = $state('');
  // Where players send requests (Heph 2026-11-12: Discord setup must flow through smoothly for a first-timer): a
  // Discord channel webhook, an Apps Script web app, or none yet. A Discord post mentions the campaign's ping, so
  // Discord itself notifies the referee (or a role, or @here).
  let postKind = $state<'discord' | 'script' | 'none'>('discord');
  let pingKind = $state<PingKind>('me');
  let pingPasted = $state('');
  const ping = $derived(postKind === 'discord' ? pingFrom(pingKind, pingPasted) : '');
  let testingDiscord = $state(false);
  let discordTest = $state<'sent' | string>('');
  async function sendDiscordTest() {
    testingDiscord = true;
    discordTest = '';
    try {
      await testPost(postUrl, ping ?? '', String(built?.manifest.title ?? 'your campaign'));
      discordTest = 'sent';
    } catch (e) {
      discordTest = (e as Error).message;
    }
    testingDiscord = false;
  }
  // The referee's bot (Heph 2026-11-15: one Discord setup, here): it reads the campaign channel live while the
  // referee's Companion is open, so a join request lands in the Inbox by itself. Its token stays on this device
  // (engine BOT_TOKENS, which the Companion reads); it is never published and never goes into a link.
  let bot = $state('');
  let botSaved = $state('');
  const appId = $derived(botAppId(bot));
  let hookGuild = $state('');
  let hookChannel = $state('');
  $effect(() => {
    const url = postKind === 'discord' && isWebhook(postUrl) ? postUrl.trim() : '';
    hookGuild = hookChannel = '';
    if (url)
      webhookInfo(url).then(
        (w) => { if (postUrl.trim() === url) { hookGuild = w.guild; hookChannel = w.channel; } },
        () => {}
      );
  });
  $effect(() => {
    const id = campaignKey;
    if (!id) return;
    idbGet(BOT_TOKENS).then((v) => { bot = botSaved = botTokens(v)[id] ?? ''; }, () => {});
  });
  async function saveBot(token: string) {
    if (!campaignKey || (token.trim() && !botAppId(token))) return;
    await idbSet(BOT_TOKENS, withBotToken(await idbGet(BOT_TOKENS), campaignKey, token));
    bot = botSaved = token.trim();
    botTest = null;
  }
  let botTest = $state<GatewayStatus | null>(null);
  async function runBotTest() {
    botTest = { state: 'connecting' };
    try {
      const channel = hookChannel || (await webhookInfo(postUrl)).channel;
      botTest = await testBot(botSaved, channel);
    } catch (e) {
      botTest = { state: 'failed', reason: `couldn't read the webhook (${(e as Error).message})` };
    }
  }
  // The bot's backlog relay, a Cloudflare Worker (engine/backlog.ts): reads what was posted while the Companion was
  // closed. Its address stays on this device next to the bot token (BACKLOG_URLS), never published.
  let backlog = $state('');
  let backlogSaved = $state('');
  let backlogCopied = $state(false);
  let backlogTest = $state<'' | 'testing' | string>('');
  $effect(() => {
    const id = campaignKey;
    if (!id) return;
    idbGet(BACKLOG_URLS).then((v) => { backlog = backlogSaved = backlogUrls(v)[id] ?? ''; }, () => {});
  });
  async function saveBacklog(url: string) {
    if (!campaignKey || (url.trim() && !isBacklogUrl(url))) return;
    await idbSet(BACKLOG_URLS, withBacklogUrl(await idbGet(BACKLOG_URLS), campaignKey, url));
    backlog = backlogSaved = url.trim();
    backlogTest = '';
  }
  async function copyBacklogScript() {
    await navigator.clipboard.writeText(BACKLOG_SCRIPT);
    backlogCopied = true;
  }
  async function runBacklogTest() {
    backlogTest = 'testing';
    try {
      const channel = hookChannel || (await webhookInfo(postUrl)).channel;
      const posts = await readBacklog(backlogSaved, botSaved, [{ id: channel }]);
      backlogTest = `ok:${posts.length}`;
    } catch (e) {
      backlogTest = (e as Error).message;
    }
  }
  // The step the last test points back to.
  const botStuck = $derived.by(() => {
    const st = botTest;
    if (st?.state === 'no-channel') return 4;
    if (st?.state !== 'failed') return 0;
    return /token/.test(st.reason) ? 2 : /Intent/.test(st.reason) ? 3 : /no server/.test(st.reason) ? 4 : 0;
  });
  // Where Publish puts the files (Scribe 0.6: adapters): the referee's own GitHub repo (preferred, Heph 2026-11-10),
  // Google Drive through their own Apps Script, or by hand as before.
  let storeKind = $state<StoreKind>('github');
  // The tooltip on Where to host explains the choice picked (Heph 2026-11-15: one dropdown instead of radio buttons).
  const STORE_TIPS: Record<StoreKind, string> = {"github": "GitHub is a free, open-source repository that anyone can use. It is unaffiliated with Hexmarch, so your files will always be yours. Hexmarch will provide step-by-step instructions for setting up your campaign.", "gitlab": "GitLab is a free alternative to GitHub that works the same way. It is unaffiliated with Hexmarch, so your files will always be yours. Hexmarch will provide step-by-step instructions for setting up your campaign.", "apps-script": "Google Drive is a popular file storage service that comes with any GMail account. Hexmarch will walk you through setting up an Apps Script, which will give Hexmarch limited access to the files on your Drive that Hexmarch will use to share your campaign with players and co-referees.", "manual": "If you have your own website or server, Hexmarch can simply hand you the campaign files and let you place them somewhere that your players and co-referees can access them."};
  let scriptUrl = $state('');
  // Repository = the referee's GitHub username / the repository name (step 2 suggests one from the campaign name).
  let ghUser = $state('');
  let ghName = $state('');
  const ghRepo = $derived(ghUser.trim() && ghName.trim() ? `${ghUser.trim()}/${ghName.trim()}` : '');
  const suggestedName = $derived(
    (built ? String(built.manifest.title) : '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-campaign'
  );
  $effect(() => {
    if (storeKind === 'github' && !ghName && built) ghName = suggestedName;
    if (storeKind === 'gitlab' && !glName && built) glName = suggestedName;
  });
  const newRepoLink = $derived(`https://github.com/new?${new URLSearchParams({ name: ghName.trim() || suggestedName, visibility: 'public', description: 'Hexmarch campaign files' })}`);
  const tokenLink = $derived(
    `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
      name: `Hexmarch Scribe ${ghName.trim() || suggestedName}`.slice(0, 40),
      description: 'Lets Hexmarch Scribe publish this campaign',
      ...(ghUser.trim() ? { target_name: ghUser.trim() } : {}),
      contents: 'write'
    })}`
  );
  let ghDir = $state('');
  let ghBranch = $state('main');
  // How Scribe gets its GitHub key (Heph 2026-12-09, turnkey setup): from the referee's own table server, a key that
  // dies within the hour (recommended), or a token pasted by hand as before.
  let ghVia = $state<'table' | 'key'>('table');
  // The table server: address and app secret on this device only (engine/table.ts). Its setup page hands them back
  // to Scribe as #table=...&secret=..., possibly in a new window, so every window reads them again on focus.
  let table = $state<TableServer | null>(null);
  let tableGithub = $state<TableGithub | null>(null);
  let tableDiscord = $state<TableDiscord | null>(null);
  let tableError = $state('');
  async function loadTable() {
    const came = readTableHash(location.hash);
    if (came) {
      await idbSet(TABLE_SERVER, came);
      history.replaceState(null, '', location.pathname + location.search);
    }
    const t = tableServer(await idbGet(TABLE_SERVER));
    if (t?.url !== table?.url || t?.secret !== table?.secret) table = t;
    tableError = '';
    if (!t) return (tableGithub = tableDiscord = null);
    try {
      ({ github: tableGithub, discord: tableDiscord } = await tableCheck(t));
    } catch (e) {
      tableGithub = tableDiscord = null;
      tableError = (e as Error).message;
    }
  }
  loadTable();
  addEventListener('focus', () => void loadTable());
  // The campaign channel, picked from the channels the table server's bot can see; the bot makes the webhook.
  let channels = $state<TableChannel[] | null>(null);
  let channelPick = $state('');
  let channelBusy = $state(false);
  let channelError = $state('');
  async function loadChannels() {
    if (!table) return;
    channelError = '';
    try {
      channels = await tableChannels(table);
      if (!channelPick && channels.length) channelPick = channels[0].id;
    } catch (e) {
      channelError = (e as Error).message;
    }
  }
  $effect(() => {
    if (tableDiscord?.ready && postKind === 'discord' && channels === null) void untrack(loadChannels);
  });
  async function useChannel() {
    if (!table || !channelPick) return;
    channelBusy = true;
    channelError = '';
    try {
      postUrl = await tableWebhook(table, channelPick, String(built?.manifest.title ?? 'Hexmarch').slice(0, 80));
      discordTest = '';
    } catch (e) {
      channelError = (e as Error).message;
    }
    channelBusy = false;
  }
  // GitLab (Heph 2026-11-17): the same four steps, on gitlab.com or a GitLab of the referee's own (Advanced).
  let glUser = $state('');
  let glName = $state('');
  let glHost = $state('https://gitlab.com');
  let glDir = $state('');
  let glBranch = $state('main');
  const glProject = $derived(glUser.trim() && glName.trim() ? `${glUser.trim()}/${glName.trim()}` : '');
  const glSite = $derived((glHost.trim() || 'https://gitlab.com').replace(/\/+$/, ''));
  let secret = $state('');
  let scriptKey = $state(newKey()); // only for a script not set up yet
  let copied = $state(false);
  function services(): Services {
    const post = postKind === 'none' ? '' : postUrl;
    if (postKind === 'discord' && post.trim() && !isWebhook(post)) throw new Error("That isn't a whole Discord webhook address. Copy it again with Copy Webhook URL.");
    const sv = storeKind === 'manual' ? staticServices(folder, post) : servicesFor(
          storeKind === 'github' ? githubStore(ghRepo, ghDir, ghBranch, ghVia === 'table' ? 'table' : undefined) : storeKind === 'gitlab' ? gitlabStore(glProject, glDir, glBranch, glSite) : appsScriptStore(scriptUrl),
          post
        );
    if (ping === null) throw new Error("That isn't a Discord user or role ID. With Developer Mode on, right-click or long-press the person or role and Copy User ID or Copy Role ID.");
    return ping && post ? { ...sv, ping } : sv;
  }
  const storeReady = $derived(storeKind === 'manual' ? !!folder : storeKind === 'github' ? !!ghRepo && (ghVia === 'table' ? !!tableGithub?.ready : !!secret) : storeKind === 'gitlab' ? !!glProject && !!secret : !!scriptUrl && !!secret);
  async function copyScript() {
    try {
      await navigator.clipboard.writeText(appsScriptCode(scriptKey));
      secret = scriptKey;
      copied = true;
    } catch {
      copied = false;
    }
  }
  let publishError = $state('');
  let justPublished = $state(false);
  const campaignKey = $derived(built ? String(built.manifest.id) : '');
  $effect(() => {
    const id = campaignKey;
    void savedAs; // read the record again after every save
    if (!id) return;
    savedCampaign(id).then((r) => {
      record = r;
      if (r?.services && !folder) {
        folder = r.services.folder;
        postUrl = r.services.post;
        ({ kind: pingKind, pasted: pingPasted } = pingChoice(r.services.ping));
        postKind = !postUrl ? (r.published ? 'none' : 'discord') : isWebhook(postUrl) ? 'discord' : 'script';
        const st = r.services.store;
        storeKind = st?.kind ?? 'manual';
        if (st?.kind === 'apps-script') scriptUrl = st.url;
        if (st?.kind === 'github') {
          ghUser = st.owner;
          ghName = st.repo;
          ghDir = st.dir;
          ghBranch = st.branch;
          ghVia = st.via === 'table' ? 'table' : 'key';
        }
        if (st?.kind === 'gitlab') {
          const cut = st.project.lastIndexOf('/');
          glUser = st.project.slice(0, cut);
          glName = st.project.slice(cut + 1);
          glHost = st.host;
          glDir = st.dir;
          glBranch = st.branch;
        }
      }
      if (r) publishSecret(id).then((v) => v && (secret = v));
    }).catch(() => (record = null));
  });
  async function publish() {
    publishError = '';
    justPublished = false;
    try {
      const sv = services();
      const viaTable = sv.store?.kind === 'github' && sv.store.via === 'table';
      if (sv.store && sv.store.kind !== 'manual' && !viaTable) await savePublishSecret(campaignKey, secret);
      publishing = true;
      const key = sv.store ? await secretFor(campaignKey, sv.store) : '';
      const out = await publishOnDevice(campaignKey, sv, new Date(), (f) =>
        upload(sv.store ?? { kind: 'manual', folder: sv.folder }, key, { 'campaign.json': f.pointer, 'snapshot.json': f.snapshot }, `Publish ${String(record?.manifest.title ?? campaignKey)}, revision ${f.snapshot.revision}`)
      );
      record = out.record;
      folder = sv.folder;
      if (!sv.store || sv.store.kind === 'manual') {
        download('campaign.json', out.pointer);
        download('snapshot.json', out.snapshot);
      }
      justPublished = true;
    } catch (e) {
      publishError = (e as Error).message;
    }
    publishing = false;
  }
  let publishing = $state(false);

  // Test (Heph 2026-11-09): is the folder serving what the last publish produced?
  let testing = $state(false);
  let test = $state<UploadReport | null | 'none' | string>(null);
  async function runTest() {
    testing = true;
    test = null;
    try {
      test = (await testUpload(campaignKey, services())) ?? 'none';
    } catch (e) {
      test = (e as Error).message;
    }
    testing = false;
  }
  const SAYS: Record<UploadCheck, string> = {
    matches: 'matches what you published',
    missing: "isn't there yet (a new upload can take a few minutes to appear)",
    older: 'is there, but an older one: upload the new file',
    different: "is there, but isn't the file you published: upload it again",
    unreadable: "can't be read: it isn't JSON, or the host doesn't let other sites read it"
  };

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
      <h2><button type="button" class="tip">Hosting<span class="tip-body">Once the campaign is built, hosting it is how your players and co-referees find it.  Once you choose where to host your campaign, <b>Publish</b> will push the campaign files there from this device.</span></button></h2>
      {#if !record}
        <p class="small muted">Save the campaign on this device first (above). Players can't join until it is published.</p>
      {:else}
        <div class="field"><button type="button" class="tip" data-tip={STORE_TIPS[storeKind]}>Where to host</button>
          <select bind:value={storeKind} aria-label="Where to host">
            <option value="github">GitHub (preferred)</option>
            <option value="gitlab">GitLab</option>
            <option value="apps-script">Google Drive</option>
            <option value="manual">My Own Host</option>
          </select></div>
        {#if storeKind === 'github'}
          <ol class="small gh">
            <li>
              Make a free <a href="https://github.com/signup" target="_blank" rel="noopener">GitHub account</a>, if you don't have one.
              <button type="button" class="tip" data-tip="GitHub stores your campaign files for free, and your players read them from there.">Why GitHub?</button>
              <label class="field">Your GitHub username <input type="text" bind:value={ghUser} placeholder="heph" autocapitalize="off" autocomplete="username" /></label>
            </li>
            <li>
              Name your <button type="button" class="tip" data-tip="A repository is a folder on GitHub. It has to be Public so players can read it, but only you can change it.">repository</button>,
              then <a href={newRepoLink} target="_blank" rel="noopener">create it on GitHub</a> and press <strong>Create repository</strong>.
              <label class="field">Repository name <input type="text" bind:value={ghName} placeholder={suggestedName} autocapitalize="off" /></label>
            </li>
            <li>
              <div class="field"><button type="button" class="tip" data-tip="With your table server, Scribe asks it for a key each time it publishes; GitHub ends that key within the hour, and it can only change files in this repository. The server is yours: a free Cloudflare Worker under your own account, set up once for all your campaigns. Or make a key on GitHub yourself and paste it, as before.">How Scribe saves there</button>
                <select bind:value={ghVia} aria-label="How Scribe saves there">
                  <option value="table">My table server (recommended)</option>
                  <option value="key">A key I paste</option>
                </select></div>
            </li>
            {#if ghVia === 'table'}
              <li>
                {#if !table}Set up your <button type="button" class="tip" data-tip="Your own free Cloudflare Worker, set up once for all your campaigns, in Hexmarch (the front page of these apps). Scribe sees it as soon as it is set up on this device.">table server</button> <a href="../" target="_blank" rel="noopener">in Hexmarch</a> first.
                {:else if tableError}<span class="bad">{tableError}</span>
                {:else if !tableGithub}<span class="muted">Checking your table server…</span>
                {:else if !tableGithub.slug}Next: <a href={tableSetupLink(table.url, location.href)} target="_blank" rel="noopener">open your table server's page</a> and press <strong>Create my GitHub App</strong>.
                {:else if !tableGithub.ready}Next: <a href={tableGithub.install_url} target="_blank" rel="noopener">pick the repositories</a> your GitHub App may write to, including {ghRepo || 'this one'}.
                {:else}✓ Your GitHub App <a href={tableGithub.html_url} target="_blank" rel="noopener">{tableGithub.slug}</a> is ready. Check that it may write to {ghRepo || 'this repository'} (<a href={tableGithub.install_url} target="_blank" rel="noopener">pick repositories</a>), then press Publish (below).{/if}
              </li>
            {:else}
            <li>
              Make a <button type="button" class="tip" data-tip="The key stays on this device and never goes into your campaign or its links. It can only touch this one repository.">key</button>
              so Scribe can save there: <a href={tokenLink} target="_blank" rel="noopener">open the key page</a>. Check that your
              repository is picked and <strong>Contents</strong> says <strong>Read and write</strong>, then press <strong>Generate token</strong> and copy it.
            </li>
            <li>Paste the key here, then press Publish (below).
              <label class="field">Key <input type="password" bind:value={secret} autocomplete="off" /></label>
            </li>
            {/if}
          </ol>
          <details class="small">
            <summary>Advanced</summary>
            <div class="row">
              <label class="field">Folder (optional) <input type="text" bind:value={ghDir} placeholder="kells" autocapitalize="off" /></label>
              <label class="field">Branch <input type="text" bind:value={ghBranch} autocapitalize="off" /></label>
            </div>
          </details>
        {/if}
        {#if storeKind === 'gitlab'}
          <ol class="small gh">
            <li>
              Make a free <a href="{glSite}/users/sign_up" target="_blank" rel="noopener">GitLab account</a>, if you don't have one.
              <label class="field">Your GitLab username <input type="text" bind:value={glUser} placeholder="heph" autocapitalize="off" autocomplete="username" /></label>
            </li>
            <li>
              Name your <button type="button" class="tip" data-tip="A project is a folder on GitLab. It has to be Public so players can read it, but only you can change it.">project</button>,
              then <a href="{glSite}/projects/new#blank_project" target="_blank" rel="noopener">create it on GitLab</a>: type the same name, set
              <strong>Visibility Level</strong> to <strong>Public</strong>, and press <strong>Create project</strong>.
              <label class="field">Project name <input type="text" bind:value={glName} placeholder={suggestedName} autocapitalize="off" /></label>
            </li>
            <li>
              Make a <button type="button" class="tip" data-tip="The key stays on this device and never goes into your campaign or its links. It can only touch this one project.">key</button>
              so Scribe can save there: <a href="{glSite}/-/user_settings/personal_access_tokens" target="_blank" rel="noopener">open the key page</a>
              and choose <strong>Generate token</strong> › <strong>Fine-grained token</strong>. Name it, pick only your project, and give it
              <strong>Project: Read</strong> and <strong>Repository: Create, Read, Update</strong>. Press <strong>Generate token</strong> and copy it.
            </li>
            <li>Paste the key here, then press Publish (below).
              <label class="field">Key <input type="password" bind:value={secret} autocomplete="off" /></label>
            </li>
          </ol>
          <details class="small">
            <summary>Advanced</summary>
            <label class="field">GitLab address <input type="url" bind:value={glHost} placeholder="https://gitlab.com" autocapitalize="off" /></label>
            <div class="row">
              <label class="field">Folder (optional) <input type="text" bind:value={glDir} placeholder="kells" autocapitalize="off" /></label>
              <label class="field">Branch <input type="text" bind:value={glBranch} autocapitalize="off" /></label>
            </div>
          </details>
        {/if}
        {#if storeKind === 'apps-script'}
          <details class="small" open={!scriptUrl}>
            <summary>Set up your script (once, about two minutes)</summary>
            <ol>
              <li>Open <a href="https://script.new" target="_blank" rel="noopener">script.new</a> signed in to Google, and name the project “Hexmarch publisher”.</li>
              <li><button class="quiet" onclick={copyScript}>Copy the script</button>{#if copied} Copied, with your key already in it.{/if} Replace everything in <code>Code.gs</code> with it, and save.</li>
              <li>Deploy › New deployment › type <strong>Web app</strong>. Execute as <strong>Me</strong>, Who has access <strong>Anyone</strong>. Deploy, and allow it to use your Drive (Google warns because the script is your own and unverified: Advanced › Go to Hexmarch publisher).</li>
              <li>Paste the Web app URL below. Your files go to the Drive folder “Hexmarch campaigns”.</li>
            </ol>
          </details>
          <label class="field">Web app URL <input type="url" bind:value={scriptUrl} placeholder="https://script.google.com/macros/s/…/exec" /></label>
          <label class="field">Key (the KEY line in your script) <input type="password" bind:value={secret} autocomplete="off" /></label>
        {/if}
        {#if storeKind === 'manual'}
          <label class="field">Folder you upload to <input type="url" bind:value={folder} placeholder="https://you.github.io/kells-1422/" /></label>
        {/if}
        <div class="field"><button type="button" class="tip" data-tip="Publishing writes what players may see: the campaign, its modules and the shared state (clock, party, what everyone knows), as it stands on this device now, plus each character's knowledge for their player alone and which requests you have answered. It is the same as Update campaign in the Companion, so either one can publish. Nothing only you should see goes in. Invite a player opens in the Companion once it is published.">Publish</button></div>
        <button disabled={!storeReady || publishing} onclick={publish}>{publishing ? 'Publishing…' : record.published ? 'Publish again' : 'Publish'}</button>
        {#if publishError}<p class="bad">{publishError}</p>{/if}
        {#if record.published}
          <p class="small muted">Published (revision {record.published.revision}, {new Date(record.published.at).toLocaleString()}).
            {#if justPublished}{#if record.services?.store && record.services.store.kind !== 'manual'}Both files are up; players see them within a few minutes.{:else}Upload <code>campaign.json</code> and <code>snapshot.json</code> into <code>{record.services?.folder}</code>, replacing the old ones.{/if}{/if}
            Players' invitations name <code>{record.services?.pointer}</code>.</p>
        {/if}
        <button disabled={!storeReady || !record.published || testing} onclick={runTest}>{testing ? 'Verifying…' : 'Verify Campaign Files'}</button>
        {#if test === 'none'}<p class="small muted">Publish first, then verify.</p>
        {:else if typeof test === 'string'}<p class="bad">{test}</p>
        {:else if test}
          <ul class="small test">
            <li class={test.pointer === 'matches' ? 'ok' : 'bad'}><code>campaign.json</code> {SAYS[test.pointer]}</li>
            <li class={test.snapshot === 'matches' ? 'ok' : 'bad'}><code>snapshot.json</code> {SAYS[test.snapshot]}{test.found !== undefined && test.snapshot !== 'matches' ? ` (revision ${test.found} there, ${record.published?.revision} published)` : ''}</li>
          </ul>
        {/if}
      {/if}
    </section>
    <section>
      <h2><button type="button" class="tip" data-tip="Where players send their join requests, and where everyone's rolls are posted. This is the campaign's default; any party can have its own channel, set in the Atlas's party box. Changes reach players when you Publish (in Hosting).">Communication</button></h2>
      {#if !record}
        <p class="small muted">Save the campaign on this device first (above).</p>
      {:else}
        <p class="small muted">Where players send requests (optional for now).</p>
        <div class="field"><select bind:value={postKind} aria-label="Where players send requests">
          <option value="discord">Discord (preferred)</option>
          <option value="script">Google Apps Script</option>
          <option value="none">Not yet</option>
        </select></div>
        {#if postKind === 'discord' && tableDiscord?.ready}
          <div class="field"><button type="button" class="tip" data-tip="Requests and rolls are posted in this channel. A channel only you and your players can see works well. Your table server's bot makes the webhook there, so it needs Manage Webhooks (its invite link asks for it).">Channel</button>
            <select bind:value={channelPick} aria-label="Campaign channel" disabled={!channels?.length}>
              {#each channels ?? [] as c (c.id)}<option value={c.id}>{c.guild_name} › #{c.name}</option>{/each}
            </select>
            <button disabled={!channelPick || channelBusy} onclick={useChannel}>{channelBusy ? 'Making…' : isWebhook(postUrl) ? 'Use this channel instead' : 'Use this channel'}</button>
            <button class="quiet" onclick={loadChannels} title="Read the channel list again, after adding a channel or the bot to another server">↻</button>
          </div>
          {#if channels && !channels.length}<p class="small muted">Your bot can't see any text channels yet. Add it to your server from the table server's page.</p>{/if}
          {#if channelError}<p class="bad small">{channelError}</p>{/if}
          {#if isWebhook(postUrl)}<p class="small ok">✓ Posting to {channels?.find((c) => c.id === hookChannel)?.name ? '#' + channels.find((c) => c.id === hookChannel)?.name : 'the chosen channel'}.</p>{/if}
        {/if}
        {#if postKind === 'discord'}
          <ol class="small gh">
            {#if !tableDiscord?.ready}
            <li>
              In your Discord server, open <strong>Server Settings</strong> › <strong>Integrations</strong> › <strong>Webhooks</strong> › <strong>New Webhook</strong>.
              Pick the <button type="button" class="tip" data-tip="Requests and rolls are posted in this channel. A channel only you and your players can see works well.">channel</button>
              for requests, then press <strong>Copy Webhook URL</strong>.
              <label class="field">Paste it here <input type="url" bind:value={postUrl} placeholder="https://discord.com/api/webhooks/…" autocomplete="off" /></label>
              {#if postUrl.trim() && !isWebhook(postUrl)}<p class="bad small">That isn't a whole Discord webhook address. Copy it again with Copy Webhook URL.</p>{/if}
            </li>
            {/if}
            <li>
              Choose who Discord <button type="button" class="tip" data-tip="Each request mentions them, so the Discord app on their phone notifies them even when no Hexmarch app is open.">pings</button> when a request arrives:
              <div class="choices">
                <label><input type="radio" name="ping" value="me" bind:group={pingKind} /> Me</label>
                <label><input type="radio" name="ping" value="role" bind:group={pingKind} /> A role</label>
                <label><input type="radio" name="ping" value="here" bind:group={pingKind} /> Everyone in the channel (@here)</label>
                <label><input type="radio" name="ping" value="none" bind:group={pingKind} /> Nobody</label>
              </div>
              {#if pingKind === 'me'}
                <div class="field"><button type="button" class="tip" data-tip="In Discord, switch on Developer Mode (User Settings › Advanced). Then right-click or long-press your name and choose Copy User ID. A mention like <@123…> works too.">Your Discord user ID</button>
                  <input type="text" bind:value={pingPasted} placeholder="123456789012345678" autocomplete="off" inputmode="numeric" aria-label="Your Discord user ID" /></div>
              {:else if pingKind === 'role'}
                <div class="field"><button type="button" class="tip" data-tip="In Discord, switch on Developer Mode (User Settings › Advanced). Then open Server Settings › Roles, right-click or long-press the role and choose Copy Role ID. A mention like <@&123…> works too.">Role ID</button>
                  <input type="text" bind:value={pingPasted} placeholder="123456789012345678" autocomplete="off" inputmode="numeric" aria-label="Role ID" /></div>
              {/if}
              {#if ping === null && pingPasted.trim()}<p class="bad small">That isn't a Discord {pingKind === 'role' ? 'role' : 'user'} ID: it is a long number, 17 to 20 digits.</p>{/if}
            </li>
            <li>
              <button disabled={!isWebhook(postUrl) || ping === null || testingDiscord} onclick={sendDiscordTest}>{testingDiscord ? 'Sending…' : 'Send a test post'}</button>
              {#if discordTest === 'sent'}<span class="ok">Sent. Check the channel{ping ? ' and your notifications' : ''}.</span>{:else if discordTest}<p class="bad small">{discordTest}</p>{/if}
            </li>
          </ol>
          {#if isWebhook(postUrl) && campaignKey}
            <div class="field"><button type="button" class="tip" data-tip="While your Companion is open, your own Discord bot reads this channel, so a player's join request lands in your Inbox by itself. Setting it up takes about five minutes, once. The token stays on this device and is never published.">Your bot</button> (optional)</div>
            <ol class="small gh">
              <li>
                <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Open the Discord Developer Portal</a> and press <button type="button" class="tip" data-tip="Sign in with your usual Discord account. Any name works, say “{built?.manifest.title ?? 'Campaign'} referee”; players see it if the bot ever posts. Tick the terms box and press Create."><strong>New Application</strong></button>.
              </li>
              <li class:stuck={botStuck === 2}>
                In the menu on the left pick <strong>Bot</strong>, press <strong>Reset Token</strong>, then <strong>Copy</strong>, and <button type="button" class="tip" data-tip="Discord shows the token only once; if you lose it, reset it again and paste the new one. Anyone holding it can act as your bot, so it stays on this device and is never published.">paste it here</button>.
                <input type="password" bind:value={bot} onchange={() => saveBot(bot)} placeholder="the bot's token" autocapitalize="off" autocomplete="off" aria-label="Bot token" />
                {#if bot.trim() && !appId}<p class="bad small">That doesn't look like a bot token. Copy it again from the Bot page.</p>{/if}
                {#if botSaved}<button onclick={() => saveBot('')}>Remove the bot</button>{/if}
              </li>
              <li class:stuck={botStuck === 3}>
                {#if appId}<a href="https://discord.com/developers/applications/{appId}/bot" target="_blank" rel="noopener">On that same Bot page</a>{:else}On that same Bot page{/if}, scroll to <button type="button" class="tip" data-tip="Without it Discord hands the bot every post with the text and files left out, so it can't see join requests."><strong>Message Content Intent</strong></button>, switch it on and press <strong>Save Changes</strong>.
              </li>
              <li class:stuck={botStuck === 4}>
                {#if appId}<a href={botInviteLink(appId, hookGuild)} target="_blank" rel="noopener">Add the bot to your server</a>{:else}Add the bot to your server (the link appears once the token is pasted){/if} and press <button type="button" class="tip" data-tip="The link already names your bot{hookGuild ? ' and the server this channel is on' : ''}, and asks only to see channels and read their messages. You need Manage Server there; if you don't have it, send the link to whoever does."><strong>Authorize</strong></button>.
              </li>
              <li>
                <button disabled={!botSaved || botTest?.state === 'connecting'} onclick={runBotTest}>{botTest?.state === 'connecting' ? 'Testing…' : 'Test the bot'}</button>
                {#if botTest?.state === 'listening'}
                  <span class="ok">Bot test successful! Your bot is successfully installed and can hear the campaign channel{botTest.server ? ` on ${botTest.server}` : ''} while the Companion is open.</span>
                {:else if botTest?.state === 'no-channel'}
                  <p class="bad small">The bot is in a server but can't see this channel. Do step 4 for this channel's server, or give the bot View Channel on the channel.</p>
                {:else if botTest?.state === 'failed'}
                  <p class="bad small">Not yet: {botTest.reason}.{botStuck ? ` See step ${botStuck}.` : ''}</p>
                {/if}
              </li>
            </ol>
            {#if botSaved}
              <div class="field"><button type="button" class="tip" data-tip="Your bot hears the channel only while your Companion is open, and Discord won't let a web page read older posts. A small Cloudflare Worker, run under your own Cloudflare account for free, can: when the Companion opens, it reads everything posted while it was closed. The Worker keeps nothing; your Companion sends it the bot token for each read.">While you're away</button> (optional)</div>
              <ol class="small gh">
                <li>Sign in to <a href="https://dash.cloudflare.com/" target="_blank" rel="noopener">Cloudflare</a> (a free account is enough) and open <button type="button" class="tip" data-tip="In the left menu: Compute (Workers) › Workers & Pages, then Create › Start with Hello World. Give it any name, such as hexmarch-backlog, and press Deploy."><strong>Workers & Pages › Create › Start with Hello World</strong></button>. Name it and Deploy.</li>
                <li><button class="quiet" onclick={copyBacklogScript}>Copy the script</button>{#if backlogCopied} Copied.{/if} Press <strong>Edit code</strong>, replace everything in <code>worker.js</code> with it, and press <strong>Deploy</strong>.</li>
                <li>
                  Copy the Worker's address and paste it here.
                  <input type="url" bind:value={backlog} onchange={() => saveBacklog(backlog)} placeholder="https://hexmarch-backlog.you.workers.dev" autocomplete="off" aria-label="Backlog Worker address" />
                  {#if backlog.trim() && !isBacklogUrl(backlog)}<p class="bad small">That isn't a Worker address. It starts with https:// and usually ends in .workers.dev. (Google Apps Script can't do this: Discord blocks it.)</p>{/if}
                  {#if backlogSaved}<button onclick={() => saveBacklog('')}>Remove the Worker</button>{/if}
                </li>
                <li>
                  <button disabled={!backlogSaved || backlogTest === 'testing'} onclick={runBacklogTest}>{backlogTest === 'testing' ? 'Testing…' : 'Test the Worker'}</button>
                  {#if backlogTest.startsWith('ok:')}
                    <span class="ok">The Worker works: it read the latest {backlogTest.slice(3)} {backlogTest.slice(3) === '1' ? 'post' : 'posts'} in the campaign channel. Your Companion now catches up whenever it opens.</span>
                  {:else if backlogTest && backlogTest !== 'testing'}
                    <p class="bad small">Not yet: {backlogTest}.</p>
                  {/if}
                </li>
              </ol>
            {/if}
          {/if}
        {/if}
        {#if postKind === 'script'}
          <label class="field">Web app URL <input type="url" bind:value={postUrl} placeholder="https://script.google.com/…/exec" /></label>
        {/if}
      {/if}
    </section>
  {/if}

  <footer class="small muted"><a href="../">Launcher</a><a href="../companion/">Companion</a><a href="../atlas/">Atlas</a></footer>
</main>
