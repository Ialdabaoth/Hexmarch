<script lang="ts">
  // Inviting a player (Heph 2026-12-12: "Atlas should still provide a link, but it should go to a panel in Hexmarch
  // that actually sends the invite", and "any invitation management that happens in Companion should also come out
  // and go into Hexmarch"). Opened as ?invite=<campaign id>&party=<id>, from the Atlas's party builder, the
  // Companion's Settings, or the Invite button by a campaign here.
  import { renderSVG } from 'uqr';
  import {
    REPLY_TO, canShare, idbGet, idbSet, invitationLink, inviteMessage, mailLink, playFor, publishAgain, readContact, savedCampaign, share, textLink,
    type SavedCampaign
  } from '../../engine';

  let { campaignKey, party: askedParty = '' }: { campaignKey: string; party?: string } = $props();

  interface Party { id: string; name: string }
  // state.characters: a character nobody plays yet can be offered to the invited player
  interface Character { id: string; name: string; player?: string; party?: string | null }

  let record = $state<SavedCampaign | null>(null);
  let loaded = $state(false);
  let parties = $state<Party[]>([]);
  let characters = $state<Character[]>([]);
  let playRevision = $state(0);
  let publishedRevision = $state(-1);
  let error = $state('');

  async function load() {
    const id = campaignKey;
    record = await savedCampaign(id);
    const { state } = await playFor(id);
    const s = (state ?? {}) as { parties?: Party[]; characters?: Character[]; revision?: number; active?: string };
    parties = Array.isArray(s.parties) ? s.parties.filter((p) => p && typeof p.id === 'string') : [];
    characters = Array.isArray(s.characters) ? s.characters.filter((c) => c && typeof c.id === 'string') : [];
    playRevision = Number(s.revision) || 0;
    const pub = (await idbGet(`published:${id}`)) as { snapshot?: { state?: { revision?: unknown } } } | undefined;
    const r = Number(pub?.snapshot?.state?.revision);
    publishedRevision = Number.isFinite(r) ? r : -1;
    if (!toParty) toParty = parties.some((p) => p.id === askedParty) ? askedParty : parties.some((p) => p.id === s.active) ? s.active! : parties[0]?.id ?? '';
    loaded = true;
  }
  $effect(() => {
    void campaignKey;
    load().catch((e) => { error = (e as Error).message; loaded = true; });
  });

  let toParty = $state('');
  let forCharacter = $state('');
  const title = $derived(String(record?.manifest.title ?? campaignKey));
  const partyName = $derived(parties.find((p) => p.id === toParty)?.name ?? '');
  const pointer = $derived(record?.services?.pointer ?? '');
  // Players need what this device has: the party must be published before its invitation leads anywhere.
  const behind = $derived(!!record?.published && playRevision > publishedRevision);

  // Where the player's answer comes back to: kept on this device, written into each invitation link.
  let replyInput = $state('');
  idbGet(REPLY_TO).then((v) => { if (typeof v === 'string' && !replyInput) replyInput = v; }, () => {});
  const replyTo = $derived(readContact(replyInput));
  function keepReplyTo() {
    if (replyTo || !replyInput.trim()) void idbSet(REPLY_TO, replyTo);
  }

  const companion = new URL('companion/', new URL('./', location.href)).href;
  const link = $derived(
    pointer && toParty
      ? invitationLink(companion, { url: pointer, role: 'player', party: toParty, ...(forCharacter ? { character: forCharacter } : {}), ...(replyTo ? { reply: replyTo } : {}) })
      : ''
  );
  const message = $derived(inviteMessage(title, partyName, link));

  let copied = $state(false);
  async function copy() {
    await navigator.clipboard.writeText(link);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
  let showQr = $state(false);
  const qr = $derived(showQr && link ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSVG(link, { border: 2 })) : '');
  const sendShare = () => share(message).catch((e) => (error = (e as Error).message));

  let publishing = $state(false);
  async function publish() {
    publishing = true;
    error = '';
    const r = await publishAgain(campaignKey);
    if (!r.ok) error = r.error;
    await load();
    publishing = false;
  }
</script>

<section>
  <h2><button type="button" class="tip" data-tip="An invitation is a link to your published campaign and one party in it. Opening it puts the campaign in the player's Companion; their answer comes back to you the same way it went out.">Invite a player</button>{#if record}<span class="small muted" style="margin-left:.4em">to {title}</span>{/if}</h2>
  {#if !loaded}
    <p class="small muted">Looking…</p>
  {:else if !record}
    <p class="bad small">This device doesn't hold {campaignKey}. Invite from the device where Scribe built it.</p>
  {:else if !record.published || !pointer}
    <p class="small">Players can't open the campaign yet. <a class="button" href="?deploy={encodeURIComponent(campaignKey)}">Deploy and publish it first</a></p>
  {:else if !parties.length}
    <p class="small">Every invitation is to a party. Make one in the Atlas (Party › New party…), then come back.</p>
  {:else}
    <div class="row">
      <label class="field">Party
        <select bind:value={toParty}>{#each parties as p (p.id)}<option value={p.id}>{p.name || p.id}</option>{/each}</select>
      </label>
      <label class="field">Character
        <select bind:value={forCharacter}>
          <option value="">They pick or make a character</option>
          {#each characters.filter((c) => !c.player) as c (c.id)}<option value={c.id}>To play {c.name}</option>{/each}
        </select>
      </label>
    </div>
    {#if behind}
      <p class="small">Players don't have your latest changes yet, so they may not find {partyName || 'the party'}.
        <button disabled={publishing} onclick={publish} title="Publishes the campaign as it stands on this device, the same as Publish again on its Deploy page">{publishing ? 'Publishing…' : 'Publish now'}</button></p>
    {/if}
    <label class="field"><button type="button" class="tip" data-tip="When the player accepts, their Companion writes the answer to this address or number for them to send. It travels inside the link only, never to a server.">Answers come back to</button>
      <input type="text" inputmode="email" autocomplete="email" placeholder="Your email or phone number" bind:value={replyInput} onchange={keepReplyTo} />
    </label>
    {#if replyInput.trim() && !replyTo}<p class="small bad">That isn't an email address or phone number.</p>{/if}
    <label class="field">Invitation link <input type="text" readonly value={link} onfocus={(e) => (e.target as HTMLInputElement).select()} /></label>
    <button onclick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
    <a class="button" href={mailLink('', message)} title="Opens your mail app with the invitation written; add the player's address and send">Email it</a>
    <a class="button" href={textLink('', message)} title="Opens your messages app with the invitation written; pick the player and send">Text it</a>
    <button class="quiet" onclick={() => (showQr = !showQr)} title="A code the player scans with their phone's camera">{showQr ? 'Hide QR code' : 'QR code'}</button>
    {#if canShare()}<button class="quiet" onclick={sendShare} title="Send it with any app on this device, such as a Discord direct message">Share…</button>{/if}
    {#if qr}<img class="invite-qr" src={qr} alt="QR code of the invitation link" width="220" height="220" />{/if}
  {/if}
  {#if error}<p class="bad small" role="status">{error}</p>{/if}
</section>

<style>
  .invite-qr { display: block; margin: 8px 0; background: #fff; border-radius: 6px; image-rendering: pixelated; }
</style>
