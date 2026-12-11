<script lang="ts">
  // Deploying one campaign (Heph 2026-12-11: "Scribe builds, Hexmarch deploys"): where its files are hosted, Publish,
  // Verify, and where players' requests and rolls go. Moved here from Scribe's Hosting and Communication sections;
  // Scribe builds the campaign and saves it on this device, and this page publishes it.
  import { untrack } from 'svelte';
  import {
    BACKLOG_SCRIPT, BACKLOG_URLS, BOT_TOKENS, TABLE_SERVER, appsScriptCode, appsScriptStore, backlogUrls, botAppId, botTokens, githubStore, gitlabStore, tableStore,
    idbGet, idbSet, inviteLink as botInviteLink, isBacklogUrl, isWebhook, newKey, pingChoice, pingFrom, publishOnDevice, publishSecret, readBacklog,
    readTableHash, savePublishSecret, savedCampaign, secretFor, servicesFor, staticServices, tableChannels, tableCheck, tableServer, tableSetupLink,
    tableWebhook, testBot, testPost, testUpload, upload, webhookInfo, withBacklogUrl, withBotToken,
    type GatewayStatus, type PingKind, type PublishResult, type SavedCampaign, type Services, type StoreKind, type TableChannel, type TableDiscord,
    type TableGithub, type TableServer, type UploadCheck, type UploadReport
  } from '../../engine';

  let { campaignKey }: { campaignKey: string } = $props();

  function download(name: string, data: unknown) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1) + '\n'], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Hosting, Publish and Communication (were Scribe's steps 8 and 9; Heph 2026-12-11: "Scribe builds, Hexmarch deploys").
  let record = $state<SavedCampaign | null>(null);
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
      await testPost(postUrl, ping ?? '', String(record?.manifest.title ?? 'your campaign'));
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
  let storeKind = $state<StoreKind>('table');
  // The tooltip on Where to host explains the choice picked (Heph 2026-11-15: one dropdown instead of radio buttons).
  const STORE_TIPS: Record<StoreKind, string> = {"table": "Your own table server keeps the campaign files and hands them to your players. Nothing else to sign up for. Pick GitHub instead for a campaign several referees share.", "github": "GitHub is a free, open-source repository that anyone can use. It is unaffiliated with Hexmarch, so your files will always be yours. Hexmarch will provide step-by-step instructions for setting up your campaign.", "gitlab": "GitLab is a free alternative to GitHub that works the same way. It is unaffiliated with Hexmarch, so your files will always be yours. Hexmarch will provide step-by-step instructions for setting up your campaign.", "apps-script": "Google Drive is a popular file storage service that comes with any GMail account. Hexmarch will walk you through setting up an Apps Script, which will give Hexmarch limited access to the files on your Drive that Hexmarch will use to share your campaign with players and co-referees.", "manual": "If you have your own website or server, Hexmarch can simply hand you the campaign files and let you place them somewhere that your players and co-referees can access them."};
  let scriptUrl = $state('');
  // Repository = the referee's GitHub username / the repository name (step 2 suggests one from the campaign name).
  let ghUser = $state('');
  let ghName = $state('');
  const ghRepo = $derived(ghUser.trim() && ghName.trim() ? `${ghUser.trim()}/${ghName.trim()}` : '');
  const suggestedName = $derived(
    (record ? String(record.manifest.title ?? '') : '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-campaign'
  );
  $effect(() => {
    if (storeKind === 'github' && !ghName && record) ghName = suggestedName;
    if (storeKind === 'gitlab' && !glName && record) glName = suggestedName;
  });
  const newRepoLink = $derived(`https://github.com/new?${new URLSearchParams({ name: ghName.trim() || suggestedName, visibility: 'public', description: 'Hexmarch campaign files' })}`);
  const tokenLink = $derived(
    `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
      name: `Hexmarch ${ghName.trim() || suggestedName}`.slice(0, 40),
      description: 'Lets Hexmarch publish this campaign',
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
  // to this page as #table=...&secret=..., possibly in a new window, so every window reads them again on focus.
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
      postUrl = await tableWebhook(table, channelPick, String(record?.manifest.title ?? 'Hexmarch').slice(0, 80));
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
          storeKind === 'table' ? tableStore(table?.url ?? '', campaignKey) : storeKind === 'github' ? githubStore(ghRepo, ghDir, ghBranch, ghVia === 'table' ? 'table' : undefined) : storeKind === 'gitlab' ? gitlabStore(glProject, glDir, glBranch, glSite) : appsScriptStore(scriptUrl),
          post
        );
    if (ping === null) throw new Error("That isn't a Discord user or role ID. With Developer Mode on, right-click or long-press the person or role and Copy User ID or Copy Role ID.");
    return ping && post ? { ...sv, ping } : sv;
  }
  const storeReady = $derived(storeKind === 'table' ? !!table : storeKind === 'manual' ? !!folder : storeKind === 'github' ? !!ghRepo && (ghVia === 'table' ? !!tableGithub?.ready : !!secret) : storeKind === 'gitlab' ? !!glProject && !!secret : !!scriptUrl && !!secret);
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
  $effect(() => {
    const id = campaignKey;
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
      const viaTable = sv.store?.kind === 'table' || (sv.store?.kind === 'github' && sv.store.via === 'table');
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

  // Shown after an automatic publish; this page's own publishes say so beside the button.
  const autoStatus: 'publishing' | PublishResult | null = null;
</script>

<h2 class="deploy-title">Deploy {record ? String(record.manifest.title ?? campaignKey) : campaignKey} <a class="button quiet" href="./">Done</a></h2>
<section>
      <h2><button type="button" class="tip">Hosting<span class="tip-body">Once the campaign is built, hosting it is how your players and co-referees find it.  Once you choose where to host your campaign, <b>Publish</b> will push the campaign files there from this device.</span></button></h2>
      {#if !record}
        <p class="small muted">This device holds no campaign by that name. Build it in Scribe and save it on this device first; players can't join until it is published.</p>
      {:else}
        <div class="field"><button type="button" class="tip" data-tip={STORE_TIPS[storeKind]}>Where to host</button>
          <select bind:value={storeKind} aria-label="Where to host">
            <option value="table">My table server (recommended)</option>
            <option value="github">GitHub (for shared campaigns)</option>
            <option value="gitlab">GitLab</option>
            <option value="apps-script">Google Drive</option>
            <option value="manual">My Own Host</option>
          </select></div>
        {#if storeKind === 'table'}
          <p class="small">
            {#if !table}Set up your <button type="button" class="tip" data-tip="Your own free Cloudflare Worker, set up once for all your campaigns. This page sees it as soon as it is set up on this device.">table server</button> <a href="#table">below</a> first.
            {:else if tableError}<span class="bad">{tableError}</span>
            {:else}Your table server keeps the campaign files; players read them from <code>{table.url}/c/{campaignKey}/</code>.{/if}
          </p>
        {/if}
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
              <div class="field"><button type="button" class="tip" data-tip="With your table server, Hexmarch asks it for a key each time it publishes; GitHub ends that key within the hour, and it can only change files in this repository. The server is yours: a free Cloudflare Worker under your own account, set up once for all your campaigns. Or make a key on GitHub yourself and paste it, as before.">How Hexmarch saves there</button>
                <select bind:value={ghVia} aria-label="How Hexmarch saves there">
                  <option value="table">My table server (recommended)</option>
                  <option value="key">A key I paste</option>
                </select></div>
            </li>
            {#if ghVia === 'table'}
              <li>
                {#if !table}Set up your <button type="button" class="tip" data-tip="Your own free Cloudflare Worker, set up once for all your campaigns. This page sees it as soon as it is set up on this device.">table server</button> <a href="#table">below</a> first.
                {:else if tableError}<span class="bad">{tableError}</span>
                {:else if !tableGithub}<span class="muted">Checking your table server…</span>
                {:else if !tableGithub.slug}Next: <a href={tableSetupLink(table.url, location.href)} target="_blank" rel="noopener">open your table server's page</a> and press <strong>Create my GitHub App</strong>.
                {:else if !tableGithub.ready}Next: <a href={tableGithub.install_url} target="_blank" rel="noopener">pick the repositories</a> your GitHub App may write to, including {ghRepo || 'this one'}.
                {:else}✓ Your GitHub App <a href={tableGithub.html_url} target="_blank" rel="noopener">{tableGithub.slug}</a> is ready. Check that it may write to {ghRepo || 'this repository'} (<a href={tableGithub.install_url} target="_blank" rel="noopener">pick repositories</a>), then press Publish (below).{/if}
              </li>
            {:else}
            <li>
              Make a <button type="button" class="tip" data-tip="The key stays on this device and never goes into your campaign or its links. It can only touch this one repository.">key</button>
              so Hexmarch can save there: <a href={tokenLink} target="_blank" rel="noopener">open the key page</a>. Check that your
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
              so Hexmarch can save there: <a href="{glSite}/-/user_settings/personal_access_tokens" target="_blank" rel="noopener">open the key page</a>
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
        <p class="small muted">Build it in Scribe and save it on this device first.</p>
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
                <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Open the Discord Developer Portal</a> and press <button type="button" class="tip" data-tip="Sign in with your usual Discord account. Any name works, say “{String(record?.manifest.title ?? 'Campaign')} referee”; players see it if the bot ever posts. Tick the terms box and press Create."><strong>New Application</strong></button>.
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
