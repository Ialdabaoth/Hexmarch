import { describe, expect, it } from 'vitest';
import { githubStore, servicesFor, tableStore, upload } from './adapters';
import { readTableHash, tableCreate, tableDiscordInvite, tableChannels, tableCheck, tablePublishKey, tableServer, tableSetupLink, tableUrl, tableWebhook } from './table';

const SECRET = 'hxt_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const SERVER = { url: 'https://hexmarch-table.me.workers.dev', secret: SECRET };

function answering(body: unknown, status = 200) {
  const asked: { url: string; body: Record<string, unknown> }[] = [];
  const f = (async (url: string, o: { body: string }) => {
    asked.push({ url, body: JSON.parse(o.body) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, asked };
}

describe('table server', () => {
  it('takes only https addresses (or this computer) and a real secret', () => {
    expect(tableUrl('https://hexmarch-table.me.workers.dev/')).toBe('https://hexmarch-table.me.workers.dev');
    expect(tableUrl('http://localhost:8787')).toBe('http://localhost:8787');
    expect(tableUrl('http://evil.example')).toBe('');
    expect(tableUrl('https://x.dev/?a=1')).toBe('');
    expect(tableServer({ url: SERVER.url, secret: 'nope' })).toBeNull();
    expect(tableServer(SERVER)).toEqual(SERVER);
  });

  it("reads the setup page's way back, and builds the way there", () => {
    expect(readTableHash(`#table=${encodeURIComponent(SERVER.url)}&secret=${SECRET}`)).toEqual(SERVER);
    expect(readTableHash('#m=abc')).toBeNull();
    expect(tableSetupLink(SERVER.url + '/', 'https://ialdabaoth.github.io/Hexmarch/scribe/#m=x')).toBe(
      'https://hexmarch-table.me.workers.dev/?return=https%3A%2F%2Fialdabaoth.github.io%2FHexmarch%2Fscribe%2F'
    );
  });

  it('checks the secret and the GitHub App', async () => {
    const { f, asked } = answering({ ok: true, github: { ready: true, slug: 'hexmarch-table-1a2b3c' } });
    expect((await tableCheck(SERVER, f)).github.slug).toBe('hexmarch-table-1a2b3c');
    expect(asked[0]).toEqual({ url: SERVER.url + '/api', body: { action: 'check', secret: SECRET } });
    await expect(tableCheck(SERVER, answering({ ok: false, auth: false, error: 'wrong app secret' }).f)).rejects.toThrow(/app secret/);
  });

  it('asks for a publish key for one repo, and says how to allow a repo it may not write to', async () => {
    const { f, asked } = answering({ ok: true, token: 'ghs_1h', expires_at: 'x' });
    expect(await tablePublishKey(SERVER, 'heph', 'kells-1422', f)).toBe('ghs_1h');
    expect(asked[0].body).toEqual({ action: 'github-token', repo: 'heph/kells-1422', secret: SECRET });
    await expect(tablePublishKey(SERVER, 'heph', 'kells-1422', answering({ ok: false, install_url: 'https://github.com/apps/x/installations/new' }).f)).rejects.toThrow(
      /may not write to heph\/kells-1422 yet\. Open https:\/\/github\.com\/apps\/x\/installations\/new/
    );
    const html = (async () => new Response('<html>Bad gateway</html>', { status: 502 })) as unknown as typeof fetch;
    await expect(tablePublishKey(SERVER, 'a', 'b', html)).rejects.toThrow(/answered 502, but not as a Hexmarch table server/);
  });

  it('a GitHub store remembers to use the table server', () => {
    expect(githubStore('heph/kells', '', 'main', 'table')).toEqual({ kind: 'github', owner: 'heph', repo: 'kells', branch: 'main', dir: '', via: 'table' });
    expect(githubStore('heph/kells')).not.toHaveProperty('via');
  });

  it('lists channels and makes a webhook through the bot', async () => {
    const ch = { guild: '1', guild_name: 'New RPG Playtest', id: '200000000000000000', name: 'kells' };
    const a = answering({ ok: true, channels: [ch] });
    expect(await tableChannels(SERVER, a.f)).toEqual([ch]);
    expect(a.asked[0].body).toEqual({ action: 'discord-channels', secret: SECRET });
    const b = answering({ ok: true, url: 'https://discord.com/api/webhooks/9/tk' });
    expect(await tableWebhook(SERVER, ch.id, 'Kells', b.f)).toBe('https://discord.com/api/webhooks/9/tk');
    expect(b.asked[0].body).toEqual({ action: 'discord-webhook', channel: ch.id, name: 'Kells', secret: SECRET });
    await expect(tableWebhook(SERVER, ch.id, 'K', answering({ ok: false, error: 'Manage Webhooks' }).f)).rejects.toThrow(/Manage Webhooks/);
  });
});

describe('campaigns hosted on the table server', () => {
  it('reads from <url>/c/<campaign>/', () => {
    const sv = servicesFor(tableStore('https://hexmarch-worker.me.workers.dev/', 'kells-1422'));
    expect(sv.pointer).toBe('https://hexmarch-worker.me.workers.dev/c/kells-1422/campaign.json');
    expect(sv.read).toBe('https://hexmarch-worker.me.workers.dev/c/kells-1422/snapshot.json');
    expect(() => tableStore('nope', 'k')).toThrow();
    expect(() => tableStore(SERVER.url, '../k')).toThrow();
  });
  it('publishes both files with the app secret', async () => {
    const { f, asked } = answering({ ok: true });
    await upload(tableStore(SERVER.url, 'kells'), SECRET, { 'campaign.json': { a: 1 }, 'snapshot.json': { b: 2 } }, 'x', f);
    expect(asked[0].url).toBe(SERVER.url + '/api');
    expect(asked[0].body).toEqual({ action: 'publish', campaign: 'kells', files: { 'campaign.json': { a: 1 }, 'snapshot.json': { b: 2 } }, secret: SECRET });
  });
  it('says when the server is too old', async () => {
    const { f } = answering({ ok: false, error: 'unknown action "publish"' });
    await expect(upload(tableStore(SERVER.url, 'kells'), SECRET, { 'campaign.json': {}, 'snapshot.json': {} }, 'x', f)).rejects.toThrow(/older/);
  });
});

describe('the shared Hexmarch server', () => {
  it('starts a table with one call and sends the table id with every call after', async () => {
    const { f, asked } = answering({ ok: true, table: 'abcdefghij12', secret: SECRET });
    const t = await tableCreate('https://hexmarch-shared.me.workers.dev', f);
    expect(t).toEqual({ url: 'https://hexmarch-shared.me.workers.dev', secret: SECRET, table: 'abcdefghij12' });
    expect(asked[0].body).toEqual({ action: 'table-create' });
    const g = answering({ ok: true, url: 'https://discord.com/oauth2/authorize?x' });
    expect(await tableDiscordInvite(t, 'https://ialdabaoth.github.io/Hexmarch/', g.f)).toMatch(/^https:\/\/discord\.com\//);
    expect(g.asked[0].body).toEqual({ action: 'discord-invite', back: 'https://ialdabaoth.github.io/Hexmarch/', table: 'abcdefghij12', secret: SECRET });
  });
  it('reads and publishes under /t/<table>/', async () => {
    const st = tableStore('https://hexmarch-shared.me.workers.dev', 'kells', 'abcdefghij12');
    expect(servicesFor(st).pointer).toBe('https://hexmarch-shared.me.workers.dev/t/abcdefghij12/c/kells/campaign.json');
    const { f, asked } = answering({ ok: true });
    await upload(st, SECRET, { 'campaign.json': {}, 'snapshot.json': {} }, 'x', f);
    expect(asked[0].body.table).toBe('abcdefghij12');
  });
});
