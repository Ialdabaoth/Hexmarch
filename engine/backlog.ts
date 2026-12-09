// The referee's Discord backlog (Heph 2026-12-08: "build the apps script version"). The live reader
// (gateway.ts) hears the campaign channel only while the Companion is open, and Discord refuses a web page's
// requests for older messages (no CORS). Google Apps Script may make them, so the referee runs a small script
// under their own Google account (BACKLOG_SCRIPT below, copied in from Scribe's Discord steps) and the
// Companion asks it, when it opens, for every post since the last one it heard.
// The script keeps nothing: each request carries the bot token to the referee's own script, over HTTPS.
import type { DiscordPost } from './gateway';

// The script's web app URL, one per campaign: {<campaign id>: url}, kept on this device like BOT_TOKENS.
// Scribe writes it, the Companion reads it. Never published.
export const BACKLOG_URLS = 'hexmarch-discord-backlog';
// The newest post read so far, per campaign and channel: {<campaign id>: {<channel id>: <message id>}}.
export const BACKLOG_CURSORS = 'hexmarch-discord-cursors';

export function isBacklogUrl(url: string): boolean {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url.trim());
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

// Asks the referee's script for the posts since each channel's cursor (the latest 100 where there is none yet),
// oldest first. A plain-text POST, so the browser sends it without asking Google first (no CORS preflight).
export async function readBacklog(url: string, token: string, channels: { id: string; after?: string }[], f: typeof fetch = fetch): Promise<DiscordPost[]> {
  const res = await f(url.trim(), { method: 'POST', body: JSON.stringify({ action: 'messages', token, channels }) });
  if (!res.ok) throw new Error(`the script said ${res.status}`);
  let r: { ok?: boolean; error?: string; posts?: DiscordPost[] };
  try {
    r = await res.json();
  } catch {
    throw new Error("the script didn't answer: check it is deployed as a web app that Anyone can use");
  }
  if (!r.ok) throw new Error(r.error || 'the script failed');
  return (r.posts ?? []).filter((p) => p && typeof p.id === 'string').sort((a, b) => (a.id === b.id ? 0 : newerId(a.id, b.id) ? 1 : -1));
}

// The script the referee pastes into script.google.com (Scribe's "Copy the script").
export const BACKLOG_SCRIPT = `// Hexmarch Discord backlog reader (hexmarch-discord-backlog/1). CC BY 4.0, E9 / Materia Mundi by Heph (Bakagaijin Productions).
//
// Your Companion hears the campaign channel live through your bot only while it is open. Discord won't let a web
// page read older messages, but it lets Google Apps Script do it. Run this under your own Google account (free),
// and when the Companion opens it asks this script for whatever was posted while it was closed.
//
// Set up once, in Scribe's Discord steps:
//   1. script.google.com > New project, delete what is there, paste this whole file, Save.
//   2. Deploy > New deployment > type Web app. Execute as: Me. Who has access: Anyone. Deploy, allow access.
//   3. Copy the Web app URL (it ends in /exec) into Scribe.
//
// It keeps nothing. Your Companion sends your bot token with each request, over HTTPS, to this script, which
// runs as you; the token is used for that one read and never stored.

var API = 'https://discord.com/api/v10';
var ID = /^\\d{15,21}$/;

function doGet() {
  return json({ ok: true, format: 'hexmarch-discord-backlog/1' });
}

function doPost(e) {
  try {
    var q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (q.action === 'messages') return json(messages(q));
    return json({ ok: false, error: 'unknown action "' + q.action + '"' });
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) });
  }
}

// {token, channels: [{id, after?}]} -> {ok, posts: [{id, channel_id, content, attachments}]}
// With "after", every message since that one (up to 1000 a channel); without it, the latest 100.
function messages(q) {
  if (typeof q.token !== 'string' || q.token.split('.').length !== 3) throw new Error('no bot token');
  var posts = [];
  (q.channels || []).forEach(function (c) {
    if (!c || !ID.test(c.id)) return;
    var after = ID.test(c.after || '') ? c.after : '';
    for (var page = 0; page < 10; page++) {
      var url = API + '/channels/' + c.id + '/messages?limit=100' + (after ? '&after=' + after : '');
      var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bot ' + q.token }, muteHttpExceptions: true });
      var code = res.getResponseCode();
      if (code === 401) throw new Error('Discord refused the bot token');
      if (code === 403) throw new Error(refused(res, c.id));
      if (code !== 200) throw new Error('Discord said ' + code + ' for channel ' + c.id + ': ' + said(res));
      var list = JSON.parse(res.getContentText());
      list.forEach(function (m) {
        posts.push({
          id: m.id,
          channel_id: m.channel_id,
          content: m.content || '',
          attachments: (m.attachments || []).map(function (a) { return { url: a.url, filename: a.filename, content_type: a.content_type }; })
        });
        if (!after || newer(m.id, after)) after = m.id;
      });
      if (list.length < 100 || !c.after) break;
    }
  });
  return { ok: true, posts: posts };
}

// A 403 is either Discord's own refusal (JSON with a code: 50001 Missing Access, 50013 Missing Permissions) or a
// block in front of Discord (an HTML page, e.g. Cloudflare refusing Google's servers). Say which.
function refused(res, id) {
  var body = res.getContentText();
  try {
    var j = JSON.parse(body);
    if (j.code === 50001) return 'the bot can\\'t see channel ' + id + ' (Discord 50001 Missing Access: is the bot in that server, with View Channel?)';
    if (j.code === 50013) return 'the bot lacks a permission in channel ' + id + ' (Discord 50013: View Channel and Read Message History)';
    return 'Discord refused channel ' + id + ': ' + (j.message || body.slice(0, 200)) + (j.code ? ' (code ' + j.code + ')' : '');
  } catch (err) {
    return 'something in front of Discord blocked the script (403, not from Discord itself): ' + said(res);
  }
}

function said(res) {
  return res.getContentText().replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 200);
}

// Discord ids grow with time; compared as text so they never lose digits.
function newer(a, b) {
  return a.length !== b.length ? a.length > b.length : a > b;
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
