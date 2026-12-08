import { describe, expect, it } from 'vitest';
import { BACKLOG_SCRIPT, advance, backlogUrls, isBacklogUrl, newerId, readBacklog, withBacklogUrl } from './backlog';

const URL1 = 'https://script.google.com/macros/s/AKfycbx_abc-123/exec';
const TOKEN = 'MTA.xyz.abc';

// The script itself, run with stand-ins for Apps Script's UrlFetchApp and ContentService.
function runScript(pages: Record<string, { id: string; channel_id: string }[]>, body: object) {
  const asked: string[] = [];
  const UrlFetchApp = {
    fetch: (url: string, o: { headers: Record<string, string> }) => {
      asked.push(url);
      expect(o.headers.Authorization).toBe(`Bot ${TOKEN}`);
      const after = /after=(\d+)/.exec(url)?.[1] ?? '';
      const list = pages[after] ?? [];
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(list) };
    }
  };
  const ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (t: string) => ({ setMimeType: () => t }) };
  const doPost = new Function('UrlFetchApp', 'ContentService', `${BACKLOG_SCRIPT}\nreturn doPost;`)(UrlFetchApp, ContentService);
  return { out: JSON.parse(doPost({ postData: { contents: JSON.stringify(body) } })), asked };
}

describe('Discord backlog', () => {
  it('keeps one script URL per campaign, only Apps Script web apps', () => {
    expect(isBacklogUrl(URL1)).toBe(true);
    expect(isBacklogUrl('https://example.com/exec')).toBe(false);
    const all = withBacklogUrl({}, 'c1', URL1);
    expect(backlogUrls(all)).toEqual({ c1: URL1 });
    expect(withBacklogUrl(all, 'c1', '')).toEqual({});
  });

  it('compares Discord ids without losing digits, and cursors only move forward', () => {
    expect(newerId('1000000000000000010', '999999999999999999')).toBe(true);
    expect(newerId('1000000000000000010', '1000000000000000011')).toBe(false);
    const c = advance({}, 'c1', [{ id: '1000000000000000005', channel_id: '200000000000000000' }, { id: '1000000000000000002', channel_id: '200000000000000000' }]);
    expect(c.c1['200000000000000000']).toBe('1000000000000000005');
  });

  it('asks the script with a plain POST and returns the posts oldest first', async () => {
    let sent: RequestInit | undefined;
    const f = (async (_u: string, o: RequestInit) => {
      sent = o;
      return new Response(JSON.stringify({ ok: true, posts: [{ id: '1000000000000000009', channel_id: 'x' }, { id: '1000000000000000003', channel_id: 'x' }] }));
    }) as unknown as typeof fetch;
    const posts = await readBacklog(URL1, TOKEN, [{ id: '200000000000000000' }], f);
    expect(posts.map((p) => p.id)).toEqual(['1000000000000000003', '1000000000000000009']);
    expect(sent!.method).toBe('POST');
    expect(sent!.headers).toBeUndefined();
    expect(JSON.parse(String(sent!.body))).toMatchObject({ action: 'messages', token: TOKEN });
    const bad = (async () => new Response(JSON.stringify({ ok: false, error: 'Discord refused the bot token' }))) as unknown as typeof fetch;
    await expect(readBacklog(URL1, TOKEN, [], bad)).rejects.toThrow('refused');
  });

  it('the script pages on through everything after the cursor, and takes the latest 100 without one', () => {
    const ch = '200000000000000000';
    const full = Array.from({ length: 100 }, (_, i) => ({ id: String(1000000000000000100n + BigInt(i)), channel_id: ch }));
    const pages = { '1000000000000000001': full, '1000000000000000199': [{ id: '1000000000000000200', channel_id: ch }] };
    const { out, asked } = runScript(pages, { action: 'messages', token: TOKEN, channels: [{ id: ch, after: '1000000000000000001' }] });
    expect(out.ok).toBe(true);
    expect(out.posts).toHaveLength(101);
    expect(asked).toHaveLength(2);
    const first = runScript({ '': full }, { action: 'messages', token: TOKEN, channels: [{ id: ch }] });
    expect(first.out.posts).toHaveLength(100);
    expect(first.asked).toHaveLength(1);
    expect(runScript({}, { action: 'messages', token: 'nope', channels: [] }).out).toEqual({ ok: false, error: 'no bot token' });
  });
});
