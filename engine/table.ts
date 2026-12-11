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
  // On the shared Hexmarch server (Heph 2026-12-11), which table of the many it holds; absent on a referee's own.
  table?: string;
}

// The shared Hexmarch table server: the default, so a referee starts with one button (Heph 2026-12-11: "a shared
// hexmarch server feels like the correct option for now, if a sad one"). A referee's own server stays possible.
export const TABLE_SHARED = 'https://hexmarch-shared.hephaistosfnord.workers.dev';
export interface TableDiscord {
  ready: boolean;
  name?: string;
  app_id?: string;
  invite?: string;
  guilds?: { id: string; name: string }[];
  error?: string;
}
export interface TableChannel {
  guild: string;
  guild_name: string;
  id: string;
  name: string;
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
  const table = typeof o.table === 'string' && /^[a-z0-9]{12}$/.test(o.table) ? o.table : '';
  return url && secret ? { url, secret, ...(table ? { table } : {}) } : null;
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
    res = await f(`${server.url}/api`, { method: 'POST', body: JSON.stringify({ ...body, ...(server.table ? { table: server.table } : {}), secret: server.secret }) });
  } catch {
    throw new PublishError("Couldn't reach your table server. Check your connection, and that its address is right.");
  }
  try {
    return await res.json();
  } catch {
    throw new PublishError(`Your table server answered ${res.status}, but not as a Hexmarch table server does. Check its address.`);
  }
}

const REFUSED = "Your table server didn't accept this device's app secret. Open its setup page from this device, or make a new secret there.";

// Is the secret right, is the GitHub App made and given repos, and is the Discord bot set up and in a server?
export async function tableCheck(server: TableServer, f: typeof fetch = fetch): Promise<{ github: TableGithub; discord: TableDiscord }> {
  const r = await call<{ github?: TableGithub; discord?: TableDiscord }>(server, { action: 'check' }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (!r.ok) throw new PublishError(`Your table server said: ${r.error ?? 'no'}`);
  return { github: r.github ?? { ready: false }, discord: r.discord ?? { ready: false } };
}

// The text channels the table server's bot can see, for a channel picker.
export async function tableChannels(server: TableServer, f: typeof fetch = fetch): Promise<TableChannel[]> {
  const r = await call<{ channels?: TableChannel[] }>(server, { action: 'discord-channels' }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (!r.ok) throw new PublishError(`Your table server couldn't list Discord channels: ${r.error ?? 'no answer'}`);
  return r.channels ?? [];
}

// A new webhook in that channel, made by the table server's bot: the campaign's (or a party's) post address.
export async function tableWebhook(server: TableServer, channel: string, name: string, f: typeof fetch = fetch): Promise<string> {
  const r = await call<{ url?: string }>(server, { action: 'discord-webhook', channel, name }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (!r.ok || !r.url) throw new PublishError(`Your table server couldn't make the webhook: ${r.error ?? 'no answer'}`);
  return r.url;
}

// A publish key for one repo, from the referee's own GitHub App; GitHub expires it within the hour.
export async function tablePublishKey(server: TableServer, owner: string, repo: string, f: typeof fetch = fetch): Promise<string> {
  const r = await call<{ token?: string; install_url?: string }>(server, { action: 'github-token', repo: `${owner}/${repo}` }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (!r.ok && r.install_url) throw new PublishError(`Your GitHub App may not write to ${owner}/${repo} yet. Open ${r.install_url}, tick that repository, and press Save.`);
  if (!r.ok || !r.token) throw new PublishError(`Your table server couldn't get a publish key: ${r.error ?? 'no answer'}`);
  return r.token;
}

// A campaign's files kept on the table server itself (Heph 2026-12-11): players read them at <url>/c/<campaign>/<file>.
export async function tablePublish(server: TableServer, campaign: string, files: Record<string, unknown>, f: typeof fetch = fetch): Promise<void> {
  const r = await call<{ files?: string[] }>(server, { action: 'publish', campaign, files }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (r.error && /unknown action/.test(r.error)) throw new PublishError('Your table server is older than campaign hosting. In Cloudflare, open the Worker\'s repository on GitHub and sync it with the template, or deploy a new one.');
  if (!r.ok) throw new PublishError(`Your table server couldn't keep the files: ${r.error ?? 'no answer'}`);
}

// A new table on the shared server: one call, nothing to set up. The answer is what this device keeps.
export async function tableCreate(url = TABLE_SHARED, f: typeof fetch = fetch): Promise<TableServer> {
  let r: { ok?: boolean; table?: string; secret?: string; error?: string };
  try {
    r = await (await f(`${url}/api`, { method: 'POST', body: JSON.stringify({ action: 'table-create' }) })).json();
  } catch {
    throw new PublishError("Couldn't reach Hexmarch's table server. Check your connection and try again.");
  }
  const t = r.ok ? tableServer({ url, secret: r.secret, table: r.table }) : null;
  if (!t) throw new PublishError(`Hexmarch's table server couldn't start a table: ${r.error ?? 'no answer'}`);
  return t;
}

// Discord's own "add to server" page for the shared Hexmarch bot; Discord sends the referee back to `back` with
// #table-discord=added:<server> or #table-discord=error:<why>.
export async function tableDiscordInvite(server: TableServer, back: string, f: typeof fetch = fetch): Promise<string> {
  const r = await call<{ url?: string }>(server, { action: 'discord-invite', back }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (!r.ok || !r.url) throw new PublishError(`Hexmarch's table server couldn't make the Discord link: ${r.error ?? 'no answer'}`);
  return r.url;
}

// The campaign channel's posts since each channel's cursor (the latest 100 where there is none yet), read through
// the table server's bot, oldest first: the referee's Companion hears join requests without a bot token of its own.
export async function tableMessages(server: TableServer, channels: { id: string; after?: string }[], f: typeof fetch = fetch): Promise<{ id: string; channel_id: string; content?: string; attachments?: { url: string; filename: string; content_type?: string }[] }[]> {
  const r = await call<{ posts?: { id: string; channel_id: string; content?: string; attachments?: { url: string; filename: string; content_type?: string }[] }[] }>(server, { action: 'messages', channels }, f);
  if (r.auth === false) throw new PublishError(REFUSED);
  if (!r.ok) throw new PublishError(`Your table couldn't read Discord: ${r.error ?? 'no answer'}`);
  const later = (a: string, b: string) => (a.length !== b.length ? a.length > b.length : a > b);
  return (r.posts ?? []).filter((p) => p && typeof p.id === 'string').sort((a, b) => (a.id === b.id ? 0 : later(a.id, b.id) ? 1 : -1));
}
