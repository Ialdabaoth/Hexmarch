// Saving a campaign on this device (SCRIBE.md section 1, step 7). The apps hand each other the campaign and play by
// links (below); this device's IndexedDB is only a cache, shared by the three apps because they share one site
// (idb-keyval's "keyval-store" database, as the Companion uses it). Scribe writes:
//   scribe-campaign:<id>  its record of the campaign: module, lockfile, services, published (hexmarch-scribe-campaign/1)
//   state:<id>            the first state file, the one every app reads and writes for that campaign (STATE_FORMAT.md)
//   invitations           the creator's Referee invitation is added to the Companion's list (below)
//   play:<id>             play the Companion sent back by link, for Publish
// A state file already there has been played with, so it is replaced only when the referee says so.

import type { Built } from './campaign';
import type { RootChoice } from './rules';
import { addHistory, buildEntry, envelope, idbGet, idbSet, savedCampaign, SCRIBE_FORMAT, type Envelope, type SavedCampaign } from '../../../engine';
// Publishing moved to the engine (engine/device.ts) when deploying moved to Hexmarch (Heph 2026-12-11); Scribe
// still uses it until the automatic publishes move too.
export { addNote, applyUpdate, buildEntry, campaignHistory, playChanges, backUrl, idbGet, idbSet, playFor, publishAgain, publishedMessage, publishOnDevice, publishSecret, savedCampaign, savePlayState, savePublishSecret, secretFor, secretKey, testUpload, SCRIBE_FORMAT } from '../../../engine';
export type { HistoryEntry, Play, PublishResult, SavedCampaign, UpdateResult } from '../../../engine';

export function scribeRecord(built: Built, root: RootChoice, site: string, now = new Date()) {
  return {
    format: SCRIBE_FORMAT,
    version: 1,
    id: String(built.manifest.id),
    site: new URL(site.replace(/\/?$/, '/'), location.href).href,
    ruleset: root.ruleset,
    manifest: built.manifest,
    lock: built.lock,
    saved: now.toISOString()
  };
}

export const campaignLink = (id: string) => `scribe:${id}`;

// Invitations (SCRIBE.md step 7 "Ready", Heph 2026-11-09): the Companion keeps every invitation on this device
// under "invitations", a list of {id, url, role: "referee" | "player", character?, name?, added}, one entry per
// campaign and role in its campaign switcher. A ready campaign gets a Referee invitation for whoever made it.
export interface Invitation {
  id: string;
  url: string;
  role: 'referee' | 'player';
  character?: string;
  name?: string;
  added: string;
}

export function withRefereeInvitation(list: unknown, url: string, name: string, now = new Date(), newId = () => crypto.randomUUID()): Invitation[] {
  const all = Array.isArray(list) ? (list as Invitation[]) : [];
  if (all.some((i) => i && i.url === url && i.role === 'referee')) return all;
  return [...all, { id: newId(), url, role: 'referee', name, added: now.toISOString() }];
}

// Saves the campaign and the creator's Referee invitation; asks before replacing a state file that is already
// on this device. Returns the campaign's link, and the state file when Scribe wrote one (the Companion starts from it).
export interface Saved {
  link: string;
  wroteState: boolean;
}
export async function saveOnDevice(built: Built, root: RootChoice, site: string, replaceState: (revision: number) => boolean): Promise<Saved> {
  const rec = scribeRecord(built, root, site);
  const link = campaignLink(rec.id);
  const kept = await savedCampaign(rec.id); // keep services and published from an earlier save
  await idbSet(`scribe-campaign:${rec.id}`, kept ? { ...kept, ...rec } : rec);
  const had = (await idbGet(`state:${rec.id}`)) as { revision?: number } | undefined;
  const wroteState = !had || replaceState(Number(had.revision) || 0);
  if (wroteState) await idbSet(`state:${rec.id}`, built.state);
  const entry = buildEntry(kept?.lock as Parameters<typeof buildEntry>[0], built.lock, wroteState && !!had);
  // building again with nothing changed adds nothing to History
  if (!kept || entry.kind !== 'built' || entry.added.length || entry.removed.length || entry.changed.length || entry.restarted) await addHistory(rec.id, entry);
  await idbSet('invitations', withRefereeInvitation(await idbGet('invitations'), link, String(built.manifest.title ?? rec.id)));
  return { link, wroteState };
}

// Apps talk by links (WORKFLOWS.md, Heph 2026-11-09): the apps hand each other data in hexmarch-mail/1 envelopes after
// "#m=" in a link; this device's storage is only a cache.
//   campaign  Scribe -> Companion: {record, state?}, the saved record (with services and published once it has
//             them) and, when Scribe has just written it, the state file to start play from
//   update    Companion -> Scribe: {state, knowledge, receipts}, the parts Publish needs, as the Companion has them
// `invite` (from the Atlas's party builder): the Companion opens Invite a player for that party.
export function campaignMessage(record: SavedCampaign, state?: unknown, invite?: { party: string }, now = new Date()): Envelope {
  return envelope({ campaign: record.id, kind: 'campaign', from: { role: 'referee' }, to: 'referee', body: { record, ...(state ? { state } : {}), ...(invite ? { invite } : {}) } }, now);
}

