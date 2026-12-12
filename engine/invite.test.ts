import { describe, expect, it } from 'vitest';
import { invitationLink, invitePage, inviteMessage, readInvite, withReplyFromHash } from './invite';

describe('invitations', () => {
  it("names Hexmarch's Invite page for a campaign and party", () => {
    expect(invitePage('https://x.test/Hexmarch/', 'kells-1', 'p-kells')).toBe('https://x.test/Hexmarch/?invite=kells-1&party=p-kells');
    expect(invitePage('https://x.test/Hexmarch/', 'kells-1')).toBe('https://x.test/Hexmarch/?invite=kells-1');
  });
  it('round-trips a player invitation, the reply in the fragment', () => {
    const l = invitationLink('https://x.test/Hexmarch/companion/', { url: 'https://t.test/t/a/campaign.json', role: 'player', party: 'p-kells', reply: 'ref@example.com' });
    const u = new URL(l);
    expect(u.search).not.toContain('reply');
    expect(readInvite(withReplyFromHash(u.search, u.hash))).toEqual({ url: 'https://t.test/t/a/campaign.json', role: 'player', party: 'p-kells', reply: 'ref@example.com' });
  });
  it('writes the message with the party when there is one', () => {
    expect(inviteMessage('Kells', 'The Pale', 'L').body).toContain('to join The Pale');
    expect(inviteMessage('Kells', '', 'L').body).not.toContain('to join');
  });
});
