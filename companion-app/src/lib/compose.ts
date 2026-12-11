// Messages a person sends from their own mail or messaging app (Heph 2026-12-11: invitations go out and come back
// by email, text or any app that can send a title and body to someone). A page can't send these itself: it opens
// the app with the message written, and the person presses Send.
import { isEmail } from './invitations';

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
