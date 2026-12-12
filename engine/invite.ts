// Invitations and the messages that carry them (Heph 2026-12-11/12: invitations go out and come back by email, text or
// any app; "Hexmarch is your table", so the referee sends them from Hexmarch). Shared by Hexmarch, which sends them,
// and the Companion, which opens them and writes the player's answer.

// What an invitation link carries: ?campaign=<link>&as=player&party=<id>&character=<id> (as, party and character optional).
export type Role = 'referee' | 'player';
export interface Invite {
  url: string;
  role: Role;
  character?: string;
  party?: string;
  // The referee's email or phone for the player's answer. It rides in the link's fragment (#reply=), which never
  // reaches the web server.
  reply?: string;
}

// An email address or a phone number, else ''.
export function readContact(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length > 120) return '';
  if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s)) return s;
  return /^\+?[0-9][0-9 ().-]{4,24}$/.test(s) ? s : '';
}

export const isEmail = (contact: string) => contact.includes('@');

export function readInvite(search: string): Invite | null {
  const q = new URLSearchParams(search);
  const url = q.get('campaign')?.trim();
  if (!url) return null;
  const role: Role = q.get('as') === 'player' ? 'player' : 'referee';
  const character = role === 'player' ? q.get('character')?.trim() || undefined : undefined;
  const p = role === 'player' ? q.get('party')?.trim() : '';
  const party = p && /^[a-z0-9-]{1,40}$/.test(p) ? p : undefined;
  const reply = role === 'player' ? readContact(q.get('reply')) : '';
  return { url, role, ...(party ? { party } : {}), ...(character ? { character } : {}), ...(reply ? { reply } : {}) };
}

// An invitation link's fragment folded into its query string, as readInvite reads it: ?campaign=…#reply=… -> ?campaign=…&reply=…
export function withReplyFromHash(search: string, hash: string): string {
  const reply = new URLSearchParams(hash.replace(/^#/, '')).get('reply');
  if (!reply) return search;
  const q = new URLSearchParams(search);
  q.set('reply', reply);
  return `?${q}`;
}

// `base`: the Companion's address, <site>/companion/.
export function invitationLink(base: string, i: Invite): string {
  const q = new URLSearchParams({ campaign: i.url });
  if (i.role === 'player') q.set('as', 'player');
  if (i.role === 'player' && i.party) q.set('party', i.party);
  if (i.role === 'player' && i.character) q.set('character', i.character);
  const reply = i.role === 'player' ? readContact(i.reply) : '';
  return `${base}?${q}${reply ? `#${new URLSearchParams({ reply })}` : ''}`;
}

// Hexmarch's Invite page for one campaign (Heph 2026-12-12: the Atlas gives a link, a panel in Hexmarch sends the
// invite): <site>/?invite=<campaign id>&party=<id>. `site`: the Hexmarch site's root, ending in '/'.
export function invitePage(site: string, campaign: string, party?: string): string {
  const q = new URLSearchParams({ invite: campaign });
  if (party) q.set('party', party);
  return `${site}?${q}`;
}

// Messages a person sends from their own mail or messaging app. A page can't send these itself: it opens the app with
// the message written, and the person presses Send.
export interface Compose {
  subject: string;
  body: string;
}

// mailto: to an email address (or to nobody yet: the person adds the address).
export function mailLink(to: string, m: Compose): string {
  const addr = to && isEmail(to) ? encodeURIComponent(to).replace(/%40/g, '@') : '';
  return `mailto:${addr}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
}

// sms: to a phone number (or to nobody yet). Texts have no subject, so it leads the body.
export function textLink(to: string, m: Compose): string {
  const num = to && !isEmail(to) ? to.replace(/[^0-9+]/g, '') : '';
  return `sms:${num}?body=${encodeURIComponent(`${m.subject}\n\n${m.body}`)}`;
}

// The one link that fits the contact: mailto for an address, sms for a number, mailto to nobody without one.
export function composeLink(to: string, m: Compose): string {
  return to && !isEmail(to) ? textLink(to, m) : mailLink(to, m);
}

export const canShare = () => typeof navigator !== 'undefined' && 'share' in navigator;

export async function share(m: Compose): Promise<boolean> {
  try {
    await navigator.share({ title: m.subject, text: m.body });
    return true;
  } catch (e) {
    if ((e as Error).name !== 'AbortError') throw e;
    return false;
  }
}

// The invitation as the referee sends it.
export function inviteMessage(campaign: string, party: string, link: string): Compose {
  return {
    subject: `Join ${campaign}`,
    body: `You're invited to ${campaign}${party ? `, to join ${party}` : ''}. Open this link on the phone or computer you'll play on:\n\n${link}`
  };
}

// Where the referee's answers come back to, kept on this device (was the Companion's Settings › replyTo).
export const REPLY_TO = 'hexmarch-reply-to';
