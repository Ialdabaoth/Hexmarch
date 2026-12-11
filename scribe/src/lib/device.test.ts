import { describe, expect, it } from 'vitest';
import { buildEntry, campaignLink, playChanges, campaignMessage, playFor, scribeRecord, withRefereeInvitation, type SavedCampaign } from './device';
import type { Built } from './campaign';

describe('saving on this device', () => {
  it('writes the record the Companion opens by scribe:<id>', () => {
    (globalThis as { location?: unknown }).location ??= { href: 'https://example.org/Hexmarch/scribe/' };
    const built = { manifest: { id: 'kells-1422', title: 'Kells 1422' }, lock: { format: 'hexmarch-lock/1', modules: [] }, state: {}, problems: [] } as unknown as Built;
    const r = scribeRecord(built, { module: 'mm-core', option: 'e9', ruleset: 'e9mm', title: '', version: '0.1.0' }, 'https://example.org/data', new Date('2026-11-08T23:00:00Z'));
    expect(r).toMatchObject({ format: 'hexmarch-scribe-campaign', version: 1, id: 'kells-1422', site: 'https://example.org/data/', ruleset: 'e9mm', saved: '2026-11-08T23:00:00.000Z' });
    expect(campaignLink(r.id)).toBe('scribe:kells-1422');
  });
});

describe("the creator's Referee invitation", () => {
  const now = new Date('2026-11-09T12:30:00Z');
  it('is added once, beside the invitations already there', () => {
    const player = { id: 'p1', url: 'https://example.org/c/other.json', role: 'player', character: 'sheet-1', added: '2026-11-01T00:00:00.000Z' };
    const once = withRefereeInvitation([player], 'scribe:kells-1422', 'Kells 1422', now, () => 'r1');
    expect(once).toEqual([player, { id: 'r1', url: 'scribe:kells-1422', role: 'referee', name: 'Kells 1422', added: '2026-11-09T12:30:00.000Z' }]);
    expect(withRefereeInvitation(once, 'scribe:kells-1422', 'Kells 1422', now, () => 'r2')).toBe(once);
  });
  it('starts a list when there is none', () => {
    expect(withRefereeInvitation(undefined, 'scribe:x', 'X', now, () => 'r')).toHaveLength(1);
  });
});

describe('apps talk by links', () => {
  const now = new Date('2026-11-09T16:30:00Z');
  it('hands the Companion the record, and the state only when Scribe wrote it', () => {
    const rec = { id: 'kells-1422', manifest: { title: 'Kells 1422' } } as unknown as SavedCampaign;
    const m = campaignMessage(rec, { revision: 1 }, undefined, now);
    expect(m).toMatchObject({ format: 'hexmarch-mail', kind: 'campaign', campaign: 'kells-1422', from: { role: 'referee' }, to: 'referee', body: { record: rec, state: { revision: 1 } } });
    expect(campaignMessage(rec, undefined, undefined, now).body).toEqual({ record: rec });
    expect(campaignMessage(rec, undefined, { party: 'red-hand' }, now).body).toEqual({ record: rec, invite: { party: 'red-hand' } });
  });
  it('publishes the play the Companion sent, unless this device holds newer', async () => {
    const sent = { state: { revision: 5, characters: [] }, knowledge: { holly: [] }, receipts: ['j1'], at: '' };
    const keys = (here: number): Record<string, unknown> => ({ 'play:k': sent, 'state:k': { revision: here, characters: [] } });
    const get = (k: Record<string, unknown>) => async (key: string) => k[key];
    expect(await playFor('k', get(keys(4)))).toEqual({ state: sent.state, knowledge: sent.knowledge, receipts: ['j1'] });
    expect((await playFor('k', get(keys(6)))).state).toEqual({ revision: 6, characters: [] });
    expect((await playFor('k', get({ 'state:k': { revision: 2 } }))).state).toEqual({ revision: 2 });
  });
});

describe('back address after an Update link', () => {
  it('returns only to the same site', async () => {
    const { backUrl } = await import('./device');
    const here = 'https://ialdabaoth.github.io/Hexmarch/scribe/#m=x';
    expect(backUrl('https://ialdabaoth.github.io/Hexmarch/?tab=inbox', here)).toBe('https://ialdabaoth.github.io/Hexmarch/?tab=inbox');
    expect(backUrl('../', here)).toBe('https://ialdabaoth.github.io/Hexmarch/');
    expect(backUrl('https://evil.example/', here)).toBeNull();
    expect(backUrl(undefined, here)).toBeNull();
  });
});

describe('history', () => {
  const lock = (mods: [string, string][]) => ({ format: 'hexmarch-lock/1' as const, module: 'kells', modules: mods.map(([id, version]) => ({ id, version, hash: '' })) });
  it('records how a build changed the modules', () => {
    const now = new Date('2026-12-11T18:00:00Z');
    expect(buildEntry(undefined, lock([['mm-core', '0.2.0']]), false, now)).toEqual({ kind: 'built', at: now.toISOString(), modules: ['mm-core 0.2.0'], added: ['mm-core 0.2.0'], removed: [], changed: [], restarted: false });
    const e = buildEntry(lock([['mm-core', '0.2.0'], ['hansa', '0.1.0']]), lock([['mm-core', '0.3.0'], ['isle-of-mists', '0.4.17']]), true, now);
    expect(e).toMatchObject({ added: ['isle-of-mists 0.4.17'], removed: ['hansa 0.1.0'], changed: ['mm-core 0.2.0 → 0.3.0'], restarted: true });
  });
});

describe('play history', () => {
  const party = (more = {}) => ({ id: 'p1', name: 'The Wanderers', at: { label: 'Pale Keep', hex: 'world:6847:8352' }, session: { number: 0, open: false }, ...more });
  it('says who joined, where, and when sessions began and finished', () => {
    const before = { parties: [party()], characters: [] };
    const joined = { parties: [party()], characters: [{ id: 'c1', name: 'Meadowblossom', party: 'p1' }] };
    expect(playChanges(before, joined)).toEqual(['Meadowblossom has joined the campaign.', 'Meadowblossom joined The Wanderers at Pale Keep.']);
    const began = { ...joined, parties: [party({ session: { number: 1, open: true } })] };
    expect(playChanges(joined, began)).toEqual(['The Wanderers session began.']);
    const moved = { ...began, parties: [party({ session: { number: 1, open: true }, at: { label: 'Kells', hex: 'x' } })] };
    expect(playChanges(began, moved)).toEqual(['The Wanderers moved to Kells.']);
    const died = { ...moved, characters: [{ id: 'c1', name: 'Meadowblossom', party: 'p1', dead: true }] };
    expect(playChanges(moved, died)).toEqual(['Meadowblossom died.']);
    const done = { ...died, parties: [party({ session: { number: 1, open: false }, at: { label: 'Kells', hex: 'x' } })] };
    expect(playChanges(died, done)).toEqual(['The Wanderers session finished.']);
  });
  it('notices a character whose data changed', () => {
    const s = { parties: [], characters: [{ id: 'c1', name: 'Ann', party: null }] };
    expect(playChanges(s, s, { c1: { a: 1 } }, { c1: { a: 2 } })).toEqual(['Ann data updated.']);
    expect(playChanges(s, s, { c1: { a: 1 } }, { c1: { a: 1 } })).toEqual([]);
  });
});
