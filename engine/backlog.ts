// The referee's Discord backlog (Heph 2026-12-08: "build the apps script version"). The live reader
// (gateway.ts) hears the campaign channel only while the Companion is open, and Discord refuses a web page's
// requests for older messages (no CORS). A small relay may make them, so the referee runs one as a free
// Cloudflare Worker under their own account (BACKLOG_SCRIPT below, copied in from Scribe's Discord steps) and
// the Companion asks it, when it opens, for every post since the last one it heard. (Heph 2026-12-09 chose the
// Worker: Discord blocks Google Apps Script's servers outright, 403 code 40333.)
// The script keeps nothing: each request carries the bot token to the referee's own script, over HTTPS.
import type { DiscordPost } from './gateway';

// The relay's URL, one per campaign: {<campaign id>: url}, kept on this device like BOT_TOKENS.
// Scribe writes it, the Companion reads it. Never published.
export const BACKLOG_URLS = 'hexmarch-discord-backlog';
// The newest post read so far, per campaign and channel: {<campaign id>: {<channel id>: <message id>}}.
export const BACKLOG_CURSORS = 'hexmarch-discord-cursors';

// A Worker's address (https://<name>.<account>.workers.dev), or the referee's own https address for it. Not an
// Apps Script web app: Discord refuses those.
export function isBacklogUrl(url: string): boolean {
  const u = url.trim();
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[\w./-]*)?$/i.test(u) && !/^https:\/\/script\.google(usercontent)?\.com/i.test(u);
}

export function backlogUrls(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object') return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && isBacklogUrl(e[1])));
}
export function withBacklogUrl(v: unknown, campaign: string, url: string): Record<string, string> {
  const all = backlogUrls(v);
  if (isBacklogUrl(url)) all[campaign] = url.trim();
  else delete all[campaign];
  return all;
}

// Discord ids grow with time; compared as text so no digits are lost.
export function newerId(a: string, b: string | undefined): boolean {
  return !b || (a.length !== b.length ? a.length > b.length : a > b);
}

export type Cursors = Record<string, Record<string, string>>;
export function cursors(v: unknown): Cursors {
  if (!v || typeof v !== 'object') return {};
  const out: Cursors = {};
  for (const [c, chans] of Object.entries(v as Record<string, unknown>)) {
    if (!chans || typeof chans !== 'object') continue;
    out[c] = Object.fromEntries(Object.entries(chans as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && /^\d{15,21}$/.test(e[1])));
  }
  return out;
}
// The cursors moved on by the posts read (live or from the backlog): never backwards.
export function advance(all: Cursors, campaign: string, posts: Pick<DiscordPost, 'id' | 'channel_id'>[]): Cursors {
  const mine = { ...(all[campaign] ?? {}) };
  for (const p of posts) if (/^\d{15,21}$/.test(p.id) && newerId(p.id, mine[p.channel_id])) mine[p.channel_id] = p.id;
  return { ...all, [campaign]: mine };
}

// Asks the referee's relay for the posts since each channel's cursor (the latest 100 where there is none yet),
// oldest first. A plain-text POST, so the browser sends it without a CORS preflight.
export async function readBacklog(url: string, token: string, channels: { id: string; after?: string }[], f: typeof fetch = fetch): Promise<DiscordPost[]> {
  const res = await f(url.trim(), { method: 'POST', body: JSON.stringify({ action: 'messages', token, channels }) });
  if (!res.ok) throw new Error(`the relay said ${res.status}`);
  let r: { ok?: boolean; error?: string; posts?: DiscordPost[] };
  try {
    r = await res.json();
  } catch {
    throw new Error("the relay didn't answer with its own reply: check the address, and that the Worker's code is this script, deployed");
  }
  if (!r.ok) throw new Error(r.error || 'the relay failed');
  return (r.posts ?? []).filter((p) => p && typeof p.id === 'string').sort((a, b) => (a.id === b.id ? 0 : newerId(a.id, b.id) ? 1 : -1));
}

// The Worker the referee pastes into Cloudflare's dashboard (Scribe's "Copy the script").
export const BACKLOG_SCRIPT = `// Hexmarch Discord backlog reader (hexmarch-discord-backlog/1), a Cloudflare Worker.
// CC BY 4.0, E9 / Materia Mundi by Heph (Bakagaijin Productions).
//
// Your Companion hears the campaign channel live through your bot only while it is open. Discord won't let a web
// page read older messages, but it lets this Worker do it. Run it under your own free Cloudflare account, and when
// the Companion opens it asks the Worker for whatever was posted while it was closed.
//
// Set up once, in Scribe's Discord steps:
//   1. dash.cloudflare.com > Workers & Pages > Create > Start with Hello World, name it, Deploy.
//   2. Edit code: replace everything in worker.js with this file, Deploy.
//   3. Copy the Worker's address (https://<name>.<you>.workers.dev) into Scribe.
//
// It keeps nothing and can only read channel messages. Your Companion sends your bot token with each request, over
// HTTPS; the token is used for that one read and never stored.

const API = 'https://discord.com/api/v10';
const ID = /^\\d{15,21}$/;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'POST') return json({ ok: true, format: 'hexmarch-discord-backlog/1' });
    try {
      const q = JSON.parse((await request.text()) || '{}');
      if (q.action === 'messages') return json(await messages(q));
      return json({ ok: false, error: 'unknown action "' + q.action + '"' });
    } catch (err) {
      return json({ ok: false, error: String((err && err.message) || err) });
    }
  }
};

// {token, channels: [{id, after?}]} -> {ok, posts: [{id, channel_id, content, attachments}]}
// With "after", every message since that one (up to 1000 a channel); without it, the latest 100.
async function messages(q) {
  if (typeof q.token !== 'string' || q.token.split('.').length !== 3) throw new Error('no bot token');
  const posts = [];
  for (const c of q.channels || []) {
    if (!c || !ID.test(c.id)) continue;
    let after = ID.test(c.after || '') ? c.after : '';
    for (let page = 0; page < 10; page++) {
      const url = API + '/channels/' + c.id + '/messages?limit=100' + (after ? '&after=' + after : '');
      const res = await fetch(url, { headers: { Authorization: 'Bot ' + q.token, 'User-Agent': 'DiscordBot (https://ialdabaoth.github.io/Hexmarch/, 1)' } });
      const body = await res.text();
      if (res.status === 401) throw new Error('Discord refused the bot token');
      if (res.status === 403) throw new Error(refused(body, c.id));
      if (res.status !== 200) throw new Error('Discord said ' + res.status + ' for channel ' + c.id + ': ' + said(body));
      const list = JSON.parse(body);
      for (const m of list) {
        posts.push({
          id: m.id,
          channel_id: m.channel_id,
          content: m.content || '',
          attachments: (m.attachments || []).map((a) => ({ url: a.url, filename: a.filename, content_type: a.content_type }))
        });
        if (!after || newer(m.id, after)) after = m.id;
      }
      if (list.length < 100 || !c.after) break;
    }
  }
  return { ok: true, posts };
}

// A 403 is Discord's own refusal (JSON with a code: 50001 Missing Access, 50013 Missing Permissions) or a block in
// front of Discord (an HTML page). Say which.
function refused(body, id) {
  try {
    const j = JSON.parse(body);
    if (j.code === 50001) return 'the bot can\\'t see channel ' + id + ' (Discord 50001 Missing Access: is the bot in that server, with View Channel?)';
    if (j.code === 50013) return 'the bot lacks a permission in channel ' + id + ' (Discord 50013: View Channel and Read Message History)';
    return 'Discord refused channel ' + id + ': ' + (j.message || body.slice(0, 200)) + (j.code ? ' (code ' + j.code + ')' : '');
  } catch (err) {
    return 'something in front of Discord blocked the relay (403, not from Discord itself): ' + said(body);
  }
}

function said(body) {
  return body.replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 200);
}

// Discord ids grow with time; compared as text so they never lose digits.
function newer(a, b) {
  return a.length !== b.length ? a.length > b.length : a > b;
}

function json(o) {
  return new Response(JSON.stringify(o), { headers: { ...CORS, 'Content-Type': 'application/json' } });
}
`;
