<script lang="ts">
  import { renderSVG } from 'uqr';
  import { app, siteRoot } from '../lib/app.svelte';
  import { isWebhookUrl } from '../lib/discord';
  import { RULESETS, isPickableRules, settingsRules } from '../rules/rules';
  import { DEFAULT_DICE_COLOR, DEFAULT_DICE_INK, showDice } from '../lib/dice3d';
  import { inviteLink, readContact, readInvite, invitationLabel, type Role } from '../lib/invitations';
  import { canShare as shareable, mailLink, share, textLink } from '../lib/compose';
  import { isScribeLink } from '../lib/campaign';

  const d20 = () => ({ sides: 20, value: 1 + Math.floor(Math.random() * 20), kept: true });
  function tryDice() {
    showDice({ dice: [d20(), d20()] }, app.diceColors);
  }

  // Which campaign this device plays in, and in which seat: one entry per invitation, as referee or as a player.
  // The seat sets the mode (Heph 2026-11-09).
  let busy = $state(false);
  async function run(f: () => Promise<unknown>) {
    busy = true;
    try {
      await f();
    } catch (e) {
      app.notify((e as Error).message);
    }
    busy = false;
  }
  const choose = (id: string) => run(() => (id ? app.chooseInvitation(id) : app.leaveCampaign()));
  const refresh = () => run(() => app.checkCampaign());

  function label(s: (typeof app.invitations)[number]): string {
    const name = app.campaigns[s.url]?.campaign.name ?? s.name ?? s.url;
    return invitationLabel(s, name, s.character ? app.character(s.character)?.name : undefined);
  }
  let invitations = $derived(app.invitations.slice().sort((a, b) => label(a).localeCompare(label(b))));

  // Until invitations arrive by sign-in, an invitation is a link, pasted here or opened.
  let joinUrl = $state('');
  let joinRole = $state<Role>('player');
  // A pasted invitation link names its own seat; a plain campaign link takes the one picked here.
  function invitation(text: string) {
    try {
      const u = new URL(text);
      if (u.searchParams.has('campaign')) return readInvite(u.search);
    } catch {
      // not a link with an invitation in it
    }
    return null;
  }
  const join = () => run(async () => {
    const i = invitation(joinUrl.trim());
    await app.useCampaign(i?.url ?? joinUrl.trim(), i?.role ?? joinRole, i?.character, i?.party);
    joinUrl = '';
  });

  // The referee's invitation link for a player: the campaign, the party they join (Heph 2026-11-10: invitations are
  // to a party) and, optionally, the character they play.
  let inviteFor = $state('');
  let inviteTo = $state('');
  // Handed here by the Atlas's party builder: that party's invitation, open and in view.
  let inviteOpen = $state(false);
  let inviteBox = $state<HTMLDetailsElement>();
  $effect(() => {
    const v = app.view;
    if (v.name !== 'settings' || !v.invite) return;
    inviteTo = v.invite;
    inviteOpen = true;
    app.view = { name: 'settings' };
    queueMicrotask(() => inviteBox?.scrollIntoView({ block: 'start' }));
  });
  // Where players' answers come back to (Heph 2026-12-11: invitations round-trip by email or text).
  let replyInput = $state(app.settings.replyTo ?? '');
  let replyTo = $derived(readContact(replyInput));
  function keepReplyTo() {
    if (replyTo !== (app.settings.replyTo ?? '') && (replyTo || !replyInput.trim())) void app.updateSettings({ replyTo });
  }
  let toParty = $derived(app.state.parties.some((p) => p.id === inviteTo) ? inviteTo : app.state.active);
  let invite = $derived(
    app.campaign
      ? inviteLink(location.origin + location.pathname, {
          url: app.campaign.published?.pointer ?? app.settings.campaign, role: 'player',
          ...(toParty ? { party: toParty } : {}), ...(inviteFor ? { character: inviteFor } : {}), ...(replyTo ? { reply: replyTo } : {})
        })
      : ''
  );
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(invite);
      app.notify('Invitation link copied');
    } catch {
      app.notify("Couldn't copy; select the link and copy it instead");
    }
  }

  // Sending the invitation (Heph 2026-12-11: "options to send an invite via a Discord DM or an email"). Email opens
  // the referee's own mail app with the message written; Share opens the device's share sheet (Discord, messages…).
  const inviteMessage = $derived({
    subject: `Join ${app.campaign?.campaign.name ?? 'my campaign'}`,
    body: `You're invited to ${app.campaign?.campaign.name ?? 'a campaign'}${app.state.parties.find((p) => p.id === toParty) ? `, to join ${app.state.parties.find((p) => p.id === toParty)!.name}` : ''}. Open this link on the phone or computer you'll play on:\n\n${invite}`
  });
  // A QR code to scan from the player's phone across the table (Heph 2026-12-11).
  let showQr = $state(false);
  const inviteQr = $derived(showQr && invite ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSVG(invite, { border: 2 })) : '');
  const canShare = shareable();
  const shareInvite = () => share(inviteMessage).catch((e) => app.notify((e as Error).message));

  let url = $state(app.settings.webhookUrl);
  let valid = $derived(!url.trim() || isWebhookUrl(url));

  // the party in use has a Discord channel of its own (set in the Atlas), not the campaign's
  const partyOwn = $derived(app.campaignWebhook !== '' && app.campaignWebhook !== (app.campaign?.published?.post ?? '').trim());

  async function saveUrl() {
    if (!valid) return;
    await app.updateSettings({ webhookUrl: url.trim() });
    app.notify(url.trim() ? 'Webhook saved' : 'Webhook removed');
  }

  async function test() {
    await app.post({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      who: `${__SUITE_NAME__} Companion`,
      label: 'Test roll',
      detail: 'The companion app is connected.',
      total: 20,
      outcome: 'success'
    });
  }
</script>

<h1>Settings</h1>

<section class="card">
  <h3>Rules</h3>
  <select aria-label="Rules" value={settingsRules(app.settings.rules).id}
    onchange={(e) => app.updateSettings({ rules: (e.target as HTMLSelectElement).value })}>
    {#each RULESETS.filter((r) => isPickableRules(r.id)) as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
  </select>
  <p class="small muted">What the Rules tab shows, and where new characters start.</p>
</section>

<section class="card" style="margin-top:0.75rem">
  <h3>Campaign</h3>
  <select aria-label="Campaign" value={app.invitation ? app.invitation.id : ''} disabled={busy}
    onchange={(e) => choose((e.target as HTMLSelectElement).value)}>
    <option value="">This device · Referee</option>
    {#each invitations as s (s.id)}<option value={s.id}>{label(s)}</option>{/each}
  </select>
  {#if app.campaign}
    <p class="small muted">
      {app.mode === 'player' ? 'Player mode: your character, your party and what your character knows.' : app.asCharacter ? `Referee, as ${app.me?.name ?? 'a character'}: what they know and carry, as their player would see it.` : 'Referee mode: everything in the campaign.'}
      Run by {app.campaign.campaign.referee || 'your referee'}. Checked {new Date(app.campaign.fetchedAt).toLocaleDateString()}.
      <button class="link" disabled={busy} onclick={refresh}>Check for changes</button>
      {#if app.invitation}<button class="link" disabled={busy} onclick={() => app.invitation && run(() => app.forgetInvitation(app.invitation!.id))}>Remove from this device</button>{/if}
    </p>
    {#if app.mode === 'referee' && app.canUpdate}
      <p class="small muted">
        {#if app.needsPublish}Changes players haven't seen yet.{:else}Published{app.campaign.published ? ` (update ${app.campaign.published.revision})` : ''}, up to date.{/if}
        <button class="link" disabled={busy} onclick={() => run(() => app.sendToScribe())}>Send to Scribe to publish</button>
      </p>
    {/if}
    {#if app.mode === 'referee'}
      <details bind:open={inviteOpen} bind:this={inviteBox}>
        <summary class="small">Invite a player</summary>
        {#if isScribeLink(app.settings.campaign) && !app.campaign.published}
          <p class="small muted">This campaign is kept only on this device, where Scribe saved it, so a player can't open it yet. Invitations open once the campaign is published.</p>
        {:else}
        <p class="small muted">Send this link to a player. Opening it adds the campaign to their switcher in player mode.</p>
        {#if !app.state.parties.length}
          <p class="small muted">Make a party first (Maps › the Atlas's Party › New party): every invitation is to a party.</p>
        {:else}
        <select aria-label="Party the player joins" value={toParty} onchange={(e) => (inviteTo = (e.target as HTMLSelectElement).value)}>
          {#each app.state.parties as p (p.id)}<option value={p.id}>To join {p.name}</option>{/each}
        </select>
        <select aria-label="Character the player plays" bind:value={inviteFor}>
          <option value="">They pick or make a character</option>
          {#each app.characters.filter((c) => c.data.owner !== 'referee') as c (c.id)}<option value={c.id}>To play {c.name}</option>{/each}
        </select>
        {#if app.needsPublish}
          <p class="small muted">Not published yet: the player wouldn't find {app.state.parties.find((p) => p.id === toParty)?.name ?? 'the party'} or your latest changes.</p>
          {#if app.canUpdate}<button class="primary" disabled={busy} onclick={() => run(() => app.sendToScribe(toParty))}>Send to Scribe to publish</button>{/if}
        {:else}
          <label class="small">Answers come back to
            <input type="text" inputmode="email" autocomplete="email" placeholder="Your email or phone number" bind:value={replyInput} onchange={keepReplyTo}
              title="When the player accepts, their app writes the answer to this address or number for them to send. It travels inside the link only." />
          </label>
          {#if replyInput.trim() && !replyTo}<p class="small bad-note">That isn't an email address or phone number.</p>{/if}
          <input readonly value={invite} aria-label="Invitation link" onfocus={(e) => (e.target as HTMLInputElement).select()} />
          <button onclick={copyInvite}>Copy link</button>
          <a class="button" href={mailLink('', inviteMessage)} title="Opens your mail app with the invitation written; add the player's address and send">Email it</a>
          <a class="button" href={textLink('', inviteMessage)} title="Opens your messages app with the invitation written; pick the player and send">Text it</a>
          <button onclick={() => (showQr = !showQr)} title="A code the player scans with their phone's camera">{showQr ? 'Hide QR code' : 'QR code'}</button>
          {#if canShare}<button onclick={shareInvite} title="Send it with any app on this device, such as a Discord direct message">Share…</button>{/if}
          {#if inviteQr}<img class="invite-qr" src={inviteQr} alt="QR code of the invitation link" width="220" height="220" />{/if}
        {/if}
        {/if}
        {/if}
      </details>
    {/if}
  {:else}
    <p class="small muted">Your characters, maps and notes on this phone, in referee mode.</p>
  {/if}
  <details>
    <summary class="small">Add a campaign</summary>
    <label for="join">Campaign or invitation link</label>
    <input id="join" bind:value={joinUrl} placeholder="https://…/campaign.json" autocapitalize="off" autocomplete="off" />
    <div class="row" style="margin-top:0.5rem">
      <label class="check small"><input type="radio" bind:group={joinRole} value="player" /> As a player</label>
      <label class="check small"><input type="radio" bind:group={joinRole} value="referee" /> As the referee</label>
      <button class="primary" disabled={busy || !joinUrl.trim()} onclick={join}>Add</button>
    </div>
  </details>
</section>

<section class="card" style="margin-top:0.75rem">
  <h3>Discord</h3>
  {#if app.mode === 'player' && app.campaignWebhook}
    <p class="small" title="Your referee set this up; there's nothing to do here.">Your rolls go to {partyOwn ? 'your party' : app.campaign?.campaign.name}'s Discord channel.</p>
  {:else}
  <p class="small muted">
    In Discord, open your channel's settings, then Integrations, Webhooks, New Webhook, and Copy Webhook URL. Paste it here.
    Anyone with this link can post to that channel, so keep it to your group.
  </p>
  {#if app.campaignWebhook && !isWebhookUrl(app.settings.webhookUrl)}
    <p class="small">Rolls go to {partyOwn ? 'your party' : app.campaign?.campaign.name}'s channel. A webhook saved here goes first.</p>
  {/if}
  <label for="hook">Webhook URL</label>
  <input id="hook" bind:value={url} placeholder="https://discord.com/api/webhooks/…" autocapitalize="off" autocomplete="off" />
  {#if !valid}<p class="small failure">That doesn't look like a Discord webhook URL.</p>{/if}
  <div class="row" style="margin-top:0.5rem">
    <button class="primary" onclick={saveUrl} disabled={!valid}>Save</button>
    <button onclick={test} disabled={!app.canPost}>Send test</button>
  </div>
  <label class="check small" style="margin-top:0.75rem">
    <input type="checkbox" checked={app.autoPosting} disabled={!app.canPost}
      onchange={(e) => app.updateSettings({ autoPost: (e.target as HTMLInputElement).checked })} />
    Post every roll to Discord automatically
  </label>
  {/if}
  {#if app.mode === 'referee' && app.campaign && !app.discordHooks.length}
    <p class="small muted bot-line">Referee's bot: in Scribe › Discord, send this campaign's requests to a Discord channel and set up the bot there, then Publish.</p>
  {:else if app.mode === 'referee' && !app.campaign}
    <p class="small muted bot-line">Referee's bot: pick a campaign first (Campaign tab or the Launcher); the bot reads that campaign's channel.</p>
  {/if}
  {#if app.mode === 'referee' && app.discordHooks.length}
    <!-- The referee's bot is set up in Scribe's Discord steps (Heph 2026-11-15: one Discord setup, in Scribe). -->
    <p class="small bot-line">
      {#if app.discordStatus.state === 'listening'}
        <span class="success">{app.discordBot ? 'Bot listening' : 'Listening'}{app.discordStatus.server ? ` ${app.discordBot ? 'on ' : ''}${app.discordStatus.server}` : ''}.</span>
      {:else if app.discordStatus.state === 'connecting'}
        <span class="muted">Bot connecting to Discord…</span>
      {:else if !app.discordBot && !app.discordTable}
        <a href={new URL('scribe/', siteRoot()).href} onclick={(e) => { e.preventDefault(); void app.goTo(new URL('scribe/', siteRoot()).href, 'Scribe'); }}>Set up the bot in Scribe › Discord</a>
      {:else}
        <span class="failure">Bot not listening{app.discordStatus.state === 'failed' ? `: ${app.discordStatus.reason}` : app.discordStatus.state === 'no-channel' ? ": it can't see the campaign channel" : ''}.</span>
        <a href={new URL('scribe/', siteRoot()).href} onclick={(e) => { e.preventDefault(); void app.goTo(new URL('scribe/', siteRoot()).href, 'Scribe'); }}>Fix it in Scribe › Discord</a>
        <button onclick={() => app.testDiscord()}>Try again</button>
      {/if}
    </p>
    {#if app.discordBot}
      <p class="small bot-line">
        {#if !app.discordBacklog}
          <span class="muted" title="Without it, posts made while this app is closed wait in the channel until you open their files by hand.">No backlog Worker: posts made while the app was closed aren't read.</span>
          <a href={new URL('scribe/', siteRoot()).href} onclick={(e) => { e.preventDefault(); void app.goTo(new URL('scribe/', siteRoot()).href, 'Scribe'); }}>Set it up in Scribe › Discord</a>
        {:else if app.backlogStatus.state === 'reading'}
          <span class="muted">Reading what was posted while you were away…</span>
        {:else if app.backlogStatus.state === 'read'}
          <span class="success" title="Your backlog Worker read the channel when the app opened; anything since, the bot hears live.">Caught up: {app.backlogStatus.posts} {app.backlogStatus.posts === 1 ? 'post' : 'posts'} read from while you were away.</span>
        {:else if app.backlogStatus.state === 'failed'}
          <span class="failure">Backlog not read: {app.backlogStatus.reason}.</span>
          <button onclick={() => app.catchUpAgain()}>Try again</button>
        {/if}
      </p>
    {/if}
  {/if}
</section>

<section class="card" style="margin-top:0.75rem">
  <h3>Dice</h3>
  <label class="check small">
    <input type="checkbox" checked={app.settings.dice3d}
      onchange={(e) => app.updateSettings({ dice3d: (e.target as HTMLInputElement).checked })} />
    Roll 3D dice on screen (tap to skip to the result)
  </label>
  <div class="row dice-color">
    <label class="small">Dice <input type="color" value={app.settings.diceColor} aria-label="Dice color"
      onchange={(e) => app.updateSettings({ diceColor: (e.target as HTMLInputElement).value })} /></label>
    <label class="small">Numbers <input type="color" value={app.settings.diceInk} aria-label="Number color"
      onchange={(e) => app.updateSettings({ diceInk: (e.target as HTMLInputElement).value })} /></label>
    <span class="swatch" style:background={app.settings.diceColor} style:color={app.settings.diceInk} aria-hidden="true">20</span>
    <button onclick={tryDice} disabled={!app.settings.dice3d}>Try it</button>
    {#if app.settings.diceColor !== DEFAULT_DICE_COLOR || app.settings.diceInk !== DEFAULT_DICE_INK}
      <button class="ghost" onclick={() => app.updateSettings({ diceColor: DEFAULT_DICE_COLOR, diceInk: DEFAULT_DICE_INK })}>Reset</button>
    {/if}
  </div>
</section>

<section class="card" style="margin-top:0.75rem">
  <h3>About</h3>
  <p class="small muted">{__SUITE_NAME__} Companion, version {__APP_VERSION__}</p>
  {#if __PATREON_URL__}
    <p class="small">Enjoying E9? <a href={__PATREON_URL__} target="_blank" rel="noopener">Support it on Patreon</a> for new modules every month.</p>
  {/if}
  <p class="small">
    A companion for OSR hexcrawl games: E9 and its settings so far. Characters can use the Materia Mundi Compendium (first edition, a setting
    within E9) or the E9 System Reference Handbook; page numbers point to whichever book the character uses.
  </p>
  <p class="small muted">
    Everything stays on this device. Install it to your home screen (Share, then Add to Home Screen on iPhone) so your browser keeps your characters, and export a backup from the Party tab.
  </p>
  <p class="small muted">
    Includes material derived from the System Reference Document 5.2 by Wizards of the Coast LLC, licensed under
    <a href="https://creativecommons.org/licenses/by/4.0/legalcode">CC BY 4.0</a>. E9 rules material is from the E9
    System Reference Handbook, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
  </p>
  <p class="small muted">
    Map icons and hex tiles: <a href="https://cmartins.itch.io/hex-tiles-fantasy">Hex Tiles: Fantasy</a> by cmartins, licensed under
    <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
  </p>
</section>

<style>
  .bot-line { margin-top: 0.75rem; display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .link { background: none; border: 0; padding: 0; min-height: 0; color: var(--accent); text-decoration: underline; font: inherit; }
  .dice-color { margin-top: 0.75rem; }
  .dice-color label { display: flex; align-items: center; gap: 0.35rem; margin: 0; }
  .swatch { display: inline-grid; place-items: center; width: 2.2rem; height: 2.2rem; border-radius: 6px; font: 700 0.95rem Georgia, serif; }
  .dice-color input[type='color'] { width: 3rem; height: 2.2rem; padding: 0.1rem; border-radius: 8px; cursor: pointer; }
  .bad-note { color: var(--bad); }
  .invite-qr { display: block; margin: 8px 0; background: #fff; border-radius: 6px; image-rendering: pixelated; }
</style>
