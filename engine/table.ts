// The referee's table server (Heph 2026-12-09, "Develop turnkey setup"): their own Cloudflare Worker, deployed with
// one button from the template repo Ialdabaoth/hexmarch-worker, speaking hexmarch-table/1. It holds the referee's own
// GitHub App key and gives Scribe a publish key that GitHub expires within the hour, for one repo, file contents only.
// (This replaces the old rule "the GitHub key never leaves Scribe": the long-lived key lives only in the referee's
// own Worker; Scribe is still the only publisher.)
//
// The Worker's address and app secret stay on this device (TABLE_SERVER), never in a campaign record or a link
// between apps. The Worker's setup page hands them back to Scribe once, as #table=<address>&secret=<secret>.
import { PublishError } from './publish';

export const TABLE_SERVER = 'hexmarch-table-server';
export const TABLE_TEMPLATE = 'https://github.com/Ialdabaoth/hexmarch-worker';
export const TABLE_DEPLOY = `https://deploy.workers.cloudflare.com/?url=${TABLE_TEMPLATE}`;

export interface TableServer {
  url: string;
  secret: string;
}
export interface TableGithub {
  ready: boolean;
  slug?: string;
  html_url?: string;
  install_url?: string;
}

// An https address (or this computer, for development), without a trailing slash.
export function tableUrl(v: string): string {
  let u: URL;
  try {
    u = new URL(v.trim());
  } catch {
    return '';
  }
  const local = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  if (u.protocol !== 'https:' && !local) return '';
  if (u.search || u.hash || u.username || u.password) return '';
  return (u.origin + u.pathname).replace(/\/+$/, '');
}

export function tableServer(v: unknown): TableServer | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const url = typeof o.url === 'string' ? tableUrl(o.url) : '';
  const secret = typeof o.secret === 'string' && /^hxt_[\w-]{20,}$/.test(o.secret) ? o.secret : '';
  return url && secret ? { url, secret } : null;
}

// The setup page's way back: "#table=<address>&secret=<secret>".
export function readTableHash(hash: string): TableServer | null {
  if (!/^#table=/.test(hash)) return null;
  const p = new URLSearchParams(hash.slice(1));
  return tableServer({ url: p.get('table') ?? '', secret: p.get('secret') ?? '' });
}

// The Worker's setup page, asked to hand the address and secret back to `back` (Scribe, without its hash).
export function tableSetupLink(url: string, back: string): string {
  const b = new URL(back);
  b.hash = '';
  return `${tableUrl(url)}/?return=${encodeURIComponent(b.href)}`;
}

async function call<T>(server: TableServer, body: Record<string, unknown>, f: typeof fetch): Promise<T & { ok: boolean; error?: string; auth?: false }> {
  let res: Response;
  try {
    // Plain text, so the browser sends it without a CORS preflight.
    res = await f(`${server.url}/api`, { method: 'POST', body: JSON.stringify({ ...body, secret: server.secret }) });
  } catch {
    throw new PublishError("Couldn't reach your table server. Check your connection, and that its address is right.");
  }
  try {
    return await res.json();
  } catch {
    throw new PublishError(`Your table server answered ${res.status}, but not as a Hexmarch table server does. Check its address.`);
  }
}

// Is the secret right, and is the GitHub App made and given repos?
export async function tableCheck(server: TableServer, f: typeof fetch = fetch): Promise<{ github: TableGithub }> {
  const r = await call<{ github?: TableGithub }>(server, { action: 'check' }, f);
  if (r.auth === false) throw new PublishError("Your table server didn't accept this device's app secret. Open its setup page from this device, or make a new secret there.");
  if (!r.ok) throw new PublishError(`Your table server said: ${r.error ?? 'no'}`);
  return { github: r.github ?? { ready: false } };
}

// A publish key for one repo, from the referee's own GitHub App; GitHub expires it within the hour.
export async function tablePublishKey(server: TableServer, owner: string, repo: string, f: typeof fetch = fetch): Promise<string> {
  const r = await call<{ token?: string; install_url?: string }>(server, { action: 'github-token', repo: `${owner}/${repo}` }, f);
  if (r.auth === false) throw new PublishError("Your table server didn't accept this device's app secret. Open its setup page from this device, or make a new secret there.");
  if (!r.ok && r.install_url) throw new PublishError(`Your GitHub App may not write to ${owner}/${repo} yet. Open ${r.install_url}, tick that repository, and press Save.`);
  if (!r.ok || !r.token) throw new PublishError(`Your table server couldn't get a publish key: ${r.error ?? 'no answer'}`);
  return r.token;
}
