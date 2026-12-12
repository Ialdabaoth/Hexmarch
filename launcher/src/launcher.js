
// The front page's own logic: plain JS, moved out of index.html when Hexmarch became a built app (Heph 2026-12-11).
import { tableCreate, tableDiscordInvite } from '../../engine/table';
import { invitationLink, readInvite, withReplyFromHash } from '../../engine/invite';
// The Launcher (Heph 2026-11-10): the site's front page. The apps sit side by side at companion/, atlas/ and scribe/, each
// installed as its own app, and share this site's browser storage. The Launcher opens them, lists and picks the campaigns
// this device holds, and backs up, restores or clears that storage. The storage is a cache: apps still talk by links.
// "hexmarch-current" (keyval-store) = {campaign: id | null, party?, character?, seat?, at}: the campaign picked here, which
// the Companion and the Atlas open with when their address names none (each app writes it too when it switches campaign
// itself). Beside the campaign, the pick from its dropdown (Heph 2026-11-10):
//   party: <id>      referee, that party active (Atlas: ?party=)
//   character: <id>  referee, as that character, NPCs included (Heph: "NPCs may not have a seat but will still need
//                    referee management"); the Companion shows them as their player would, the Atlas shows their fog (?as=)
//   seat: <id>       a player seat on this device (one invitation = one character): player mode
// none of the three: referee, all parties.
const CURRENT = 'hexmarch-current';
let RESET_WAITING = false;  // after a reset an open app may still hold a database; reading it now would make it again
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const say = (t, bad) => { $('status').textContent = t; $('status').className = 'small' + (bad ? ' bad' : ''); };

// --- IndexedDB, plainly (the apps use idb-keyval: database "keyval-store", store "keyval")
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDb(name, version) {
  return new Promise((ok, no) => { const r = version ? indexedDB.open(name, version) : indexedDB.open(name);
    // never make an app's database here: only keyval-store is made, with the store idb-keyval itself would make
    r.onupgradeneeded = () => { if (name === 'keyval-store' && !version) r.result.createObjectStore('keyval'); else if (!version) r.transaction.abort(); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error(`${name} is open in another app; close the apps and try again.`)); });
}
async function kv(op, key, value) {
  const db = await openDb('keyval-store');
  try { const tx = db.transaction('keyval', op === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('keyval');
    return op === 'get' ? await req(st.get(key)) : await req(st.put(value, key)); } finally { db.close(); }
}
async function databases() { try { return (await indexedDB.databases()).map(d => d.name).filter(Boolean); } catch (e) { return ['keyval-store', 'hexmarch-portraits']; } }
async function dumpDb(name) {
  const db = await openDb(name); const out = {};
  try { for (const s of db.objectStoreNames) { const st = db.transaction(s).objectStore(s);
    const [keys, values] = await Promise.all([req(st.getAllKeys()), req(st.getAll())]); out[s] = { keyPath: st.keyPath, auto: st.autoIncrement, rows: keys.map((k, i) => [k, values[i]]) }; } }
  finally { db.close(); }
  return out;
}

// --- Campaigns: Scribe's records (scribe-campaign:<id>) and the Companion's seats (invitations, campaigns)
async function campaignList() {
  const db = await openDb('keyval-store'); const found = new Map();
  try {
    const st = db.transaction('keyval').objectStore('keyval');
    const [keys, values] = await Promise.all([req(st.getAllKeys()), req(st.getAll())]);
    const at = k => values[keys.indexOf(k)];
    keys.forEach((k, i) => { if (typeof k === 'string' && k.startsWith('scribe-campaign:')) { const r = values[i] || {}, id = k.slice(16);
      found.set(id, { id, title: r.manifest?.title || r.manifest?.name || id, scribe: true, seats: [], saved: r.saved, published: r.published }); } });
    // the play state (state:<id>, shared by the Companion and the Atlas): its parties and characters
    const cache = at('campaigns') || {}, seats = Array.isArray(at('invitations')) ? at('invitations') : [];
    for (const s of seats) { const c = cache[s.url]?.campaign || {}; const id = c.id || (String(s.url).startsWith('scribe:') ? String(s.url).slice(7) : s.url);
      const e = found.get(id) || { id, title: c.title || c.name || s.name || id, scribe: false, seats: [] }; e.seats.push(s); found.set(id, e); }
    for (const e of found.values()) { const st = at('state:' + e.id) || {}; e.parties = Array.isArray(st.parties) ? st.parties : []; e.characters = Array.isArray(st.characters) ? st.characters : []; }
  } finally { db.close(); }
  return [...found.values()].sort((a, b) => a.title.localeCompare(b.title));
}
async function showCampaigns() {
  let list = [], cur = null;
  try { list = await campaignList(); cur = (await kv('get', CURRENT))?.campaign ?? null; } catch (e) { $('campaigns').innerHTML = `<li class="bad small">${esc(e.message)}</li>`; return; }
  const opt = (v, t, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`;
  // the dropdown: what the referee can open (all, a party, any character), then this device's player seats
  const choices = c => {
    const referee = c.scribe || c.seats.some(s => s.role === 'referee'), sel = lastPick(c.id), out = [];
    const nameOf = id => c.characters.find(x => x.id === id)?.name;
    if (referee) {
      const pname = id => c.parties.find(p => p.id === id)?.name || id;
      out.push('<optgroup label="Referee">' + opt('', 'All parties', sel) + c.parties.map(p => opt('p:' + p.id, p.name || p.id, sel)).join('') + '</optgroup>');
      const chars = [...c.characters].sort((a, b) => (a.party ? 0 : 1) - (b.party ? 0 : 1) || String(a.party || '').localeCompare(String(b.party || '')) || a.name.localeCompare(b.name));  // no party last
      if (chars.length) out.push('<optgroup label="Referee, as a character">' + chars.map(x => opt('c:' + x.id, `${x.name}${x.player ? '' : ' (NPC)'} · ${x.party ? pname(x.party) : 'no party'}`, sel)).join('') + '</optgroup>');
    }
    const mine = c.seats.filter(s => s.role !== 'referee');
    if (mine.length) out.push('<optgroup label="Playing">' + mine.map(s => opt('s:' + s.id, s.character ? (nameOf(s.character) || s.name || s.character) : '(Roll a character)', sel)).join('') + '</optgroup>');
    return out.length > 1 || (out.length && !referee) || c.parties.length || c.characters.length ? `<select data-as="${esc(c.id)}" aria-label="Open as">${out.join('')}</select> ` : '';
  };
  const row = c => {
    const roles = [...new Set(c.seats.map(s => s.role === 'referee' ? 'Referee' : 'Player'))];
    const what = [c.scribe ? 'made in Scribe here' : '', roles.join(' and '), c.published ? `published (revision ${c.published.revision})` : ''].filter(Boolean).join(' · ');
    return `<li class="${c.id === cur ? 'current' : ''}"><b>${esc(c.title)}</b>${c.id === cur ? ' <span class="small muted">(picked)</span>' : ''}<br><span class="small muted">${esc(what)}</span><br>`
      + choices(c) + `<button data-pick="${esc(c.id)}" data-open="companion">Companion</button><button data-pick="${esc(c.id)}" data-open="atlas">Atlas</button>`
      + (c.scribe ? `<button class="quiet" data-pick="${esc(c.id)}" data-open="scribe">Scribe</button>`
        + `<a class="button quiet" href="?deploy=${encodeURIComponent(c.id)}" title="Where the campaign's files are hosted, Publish, and where players' requests and rolls go">Deploy</a>`
        + `<a class="button quiet" href="?session=${encodeURIComponent(c.id)}" title="Start or end a party's session; your rules account for what happens then">Session</a>`
        + `<a class="button quiet" href="?invite=${encodeURIComponent(c.id)}" title="Make a player's invitation to one of its parties and send it by email, text, QR code or any app">Invite</a>` : '')
      + seatsLine(c) + `</li>`;
  };
  $('campaigns').innerHTML = (list.length ? list.map(row).join('') : '<li class="muted small">No campaigns on this device yet.</li>')
    + `<li class="${cur === null ? 'current' : ''}"><b>All local data</b><br><span class="small muted">The apps offer every module this device has.</span><br>`
    + `<button class="quiet" data-pick="" data-open="companion">Companion</button><button class="quiet" data-pick="" data-open="atlas">Atlas</button></li>`;
}
// This device's invitations to the campaign (the Companion's "invitations"), each with Remove (Heph 2026-12-12: invitation
// management lives in Hexmarch). Scribe's own campaign has no Remove: Scribe made it here.
function seatsLine(c) {
  if (!c.seats.length) return '';
  const nameOf = id => c.characters.find(x => x.id === id)?.name;
  const one = s => `${s.role === 'referee' ? 'Referee' : `Player${s.character ? `, ${esc(nameOf(s.character) || s.name || s.character)}` : ''}`}`
    + (String(s.url).startsWith('scribe:') ? '' : ` <button class="quiet" data-forget="${esc(s.id)}" title="Takes this invitation off this device. The campaign stays where it is published; open the invitation again to come back.">Remove</button>`);
  return `<details class="small"><summary>Invitations on this device (${c.seats.length})</summary><ul>${c.seats.map(s => `<li>${one(s)}</li>`).join('')}</ul></details>`;
}
// Removes one invitation; the Companion's copy of the campaign goes too once no invitation uses it. The Companion takes the
// new list when it next opens or comes back to the front.
async function forgetSeat(id) {
  const seats = (await kv('get', 'invitations')) || [], seat = seats.find(s => s.id === id); if (!seat) return;
  const left = seats.filter(s => s.id !== id);
  await kv('put', 'invitations', left);
  if (!left.some(s => s.url === seat.url)) { const cache = (await kv('get', 'campaigns')) || {}; if (seat.url in cache) { delete cache[seat.url]; await kv('put', 'campaigns', cache); } }
  const settings = await kv('get', 'settings');
  if (settings && settings.invitation === id) await kv('put', 'settings', { ...settings, campaign: '', invitation: '' });
  const cur = await kv('get', CURRENT);
  if (cur && cur.seat === id) await kv('put', CURRENT, { campaign: null, at: new Date().toISOString() });
}
// the last pick per campaign, on this device (a convenience: the apps read hexmarch-current, not this)
const PICK = 'hexmarch-launcher-pick:';
function lastPick(id) { try { return localStorage.getItem(PICK + id) || ''; } catch (e) { return ''; } }
$('campaigns').addEventListener('change', e => { const s = e.target.closest('select[data-as]'); if (s) try { localStorage.setItem(PICK + s.dataset.as, s.value); } catch (x) {} });
$('campaigns').addEventListener('click', async e => {
  const f = e.target.closest('button[data-forget]');
  if (f) { try { await forgetSeat(f.dataset.forget); say('Invitation removed from this device.'); } catch (x) { say(x.message || String(x), true); } showCampaigns(); return; }
  const b = e.target.closest('button[data-open]'); if (!b) return;
  const id = b.dataset.pick || null, app = b.dataset.open;
  const v = id ? (b.closest('li').querySelector('select[data-as]')?.value || '') : '';
  const pick = { party: v.startsWith('p:') ? v.slice(2) : null, character: v.startsWith('c:') ? v.slice(2) : null, seat: v.startsWith('s:') ? v.slice(2) : null };
  try { await kv('put', CURRENT, { campaign: id, ...pick, at: new Date().toISOString() }); } catch (x) { say(x.message, true); return; }
  // the apps open on hexmarch-current; the Atlas also takes the view in its address (?party=, ?as=)
  const q = new URLSearchParams();
  if (app === 'atlas' && pick.party) q.set('party', pick.party);
  if (app === 'atlas' && pick.character) q.set('as', pick.character);
  // a new window, so an installed app takes it (never this page turning into the app)
  const url = `${app}/${q.size ? '?' + q : ''}`;
  if (!window.open(url, '_blank')) location.href = url;
});

// Add a campaign from its link (was the Companion's Settings › Add a campaign): an invitation link names its own seat; a
// plain campaign link takes the one picked here. The Companion opens it and keeps the invitation.
$('join-add')?.addEventListener('click', () => {
  const text = $('join-url').value.trim(); if (!text) return;
  let i = null; try { const u = new URL(text); if (u.searchParams.has('campaign')) i = readInvite(withReplyFromHash(u.search, u.hash)); } catch (x) {}
  if (!i && !/^https:\/\//.test(text)) { say("That isn't a campaign or invitation link.", true); return; }
  const role = document.querySelector('input[name="join-role"]:checked')?.value === 'referee' ? 'referee' : 'player';
  const url = invitationLink(new URL('companion/', location.href).href, i ?? { url: text, role });
  $('join-url').value = '';
  if (!window.open(url, '_blank')) location.href = url;
});

// --- What the device keeps
async function showStores() {
  const rows = [];
  for (const n of await databases()) { if (RESET_WAITING) break; try { const d = await dumpDb(n); rows.push([`Database “${n}”`, Object.values(d).reduce((t, s) => t + s.rows.length, 0) + ' entries']); } catch (e) { rows.push([n, e.message]); } }
  rows.push(['Settings (local storage)', localStorage.length + ' entries']);
  try { rows.push(['Offline copies of the apps', (await caches.keys()).length + ' caches']); } catch (e) {}
  try { rows.push(['Installed helpers (service workers)', (await navigator.serviceWorker.getRegistrations()).length + '']); } catch (e) {}
  try { const q = await navigator.storage.estimate(); rows.push(['Space used', (q.usage / 1048576).toFixed(1) + ' MB']); } catch (e) {}
  $('stores').innerHTML = rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="muted">${esc(b)}</td></tr>`).join('');
}

// --- Backup: every database, every store, every entry; Blobs (portraits) as data: links
const toData = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function pack(v) {
  if (v instanceof Blob) return { $blob: await toData(v), type: v.type };
  if (v instanceof Date) return { $date: v.toISOString() };
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return { $bytes: await toData(new Blob([v])) };
  if (Array.isArray(v)) return Promise.all(v.map(pack));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = await pack(v[k]); return o; }
  return v;
}
async function unpack(v) {
  if (Array.isArray(v)) return Promise.all(v.map(unpack));
  if (v && typeof v === 'object') {
    if (typeof v.$blob === 'string') return (await fetch(v.$blob)).blob();
    if (typeof v.$date === 'string') return new Date(v.$date);
    if (typeof v.$bytes === 'string') return (await fetch(v.$bytes)).arrayBuffer();
    const o = {}; for (const k of Object.keys(v)) o[k] = await unpack(v[k]); return o;
  }
  return v;
}
$('export').addEventListener('click', async () => {
  try {
    say('Packing…'); const dbs = {};
    for (const n of await databases()) dbs[n] = await pack(await dumpDb(n));
    const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    const file = { format: 'hexmarch-backup', version: 1, at: new Date().toISOString(), site: location.href, databases: dbs, localStorage: ls };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
    a.download = `hexmarch-backup-${file.at.slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    say('Backup saved to your downloads.');
  } catch (e) { say(`Couldn't make the backup: ${e.message || e}`, true); }
});
$('import').addEventListener('click', () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    try {
      const f = JSON.parse(await inp.files[0].text());
      if (f?.format !== 'hexmarch-backup' || f.version !== 1) throw new Error("that isn't a Hexmarch backup file");
      for (const [name, stores] of Object.entries(f.databases || {})) {
        // open the database, adding any store the backup has and this device lacks (or the whole database)
        const make = v => new Promise((ok, no) => { const r = v ? indexedDB.open(name, v) : indexedDB.open(name);
          r.onupgradeneeded = () => { for (const s of Object.keys(stores)) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, stores[s].keyPath ? { keyPath: stores[s].keyPath, autoIncrement: stores[s].auto } : { autoIncrement: stores[s].auto }); };
          r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error(`${name} is open in another app; close the apps and try again.`)); });
        let db = await make(0);
        if (Object.keys(stores).some(s => !db.objectStoreNames.contains(s))) { const v = db.version + 1; db.close(); db = await make(v); }
        try { for (const [s, d] of Object.entries(stores)) { const rows = await unpack(d.rows); const tx = db.transaction(s, 'readwrite'), st = tx.objectStore(s);
          for (const [k, v] of rows) st.keyPath ? st.put(v) : st.put(v, k); await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); } }
        finally { db.close(); }
      }
      for (const [k, v] of Object.entries(f.localStorage || {})) localStorage.setItem(k, v);
      say(`Backup from ${String(f.at).slice(0, 10)} restored. Reload any open app.`); refresh();
    } catch (e) { say(`Couldn't restore: ${e.message || e}`, true); }
  };
  inp.click();
});
$('reset').addEventListener('click', async () => {
  if (!confirm(`Delete everything ${location.host} keeps in this browser: the apps' campaigns, characters, invitations, keys, settings and offline copies (and anything other pages on ${location.host} keep)? Export a backup first if you might want it back.`)) return;
  try {
    // an open app holds its database open; the delete then waits and finishes by itself once that window closes
    let waiting = 0; RESET_WAITING = true;
    for (const n of await databases()) await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(n); r.onsuccess = ok; r.onerror = () => no(r.error); r.onblocked = () => { waiting++; ok(); }; });
    localStorage.clear(); sessionStorage.clear();
    try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) {}
    try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch (e) {}
    say(waiting ? 'Cleared. An app is still open: close every Hexmarch app window and the rest clears by itself.' : 'This device is clear. Close any open app windows; they start fresh next time.');
    if (!waiting) { RESET_WAITING = false; setTimeout(refresh, 300); }
  } catch (e) { say(`Couldn't finish: ${e.message || e}`, true); }
});

// --- The referee's table server (Heph 2026-12-11: "Hexmarch is your table"): their own Cloudflare Worker from the
// template Ialdabaoth/hexmarch-worker (hexmarch-table/1). Address and app secret stay on this device under
// "hexmarch-table-server" {url, secret}, which Scribe reads (engine/table.ts); its setup page hands them back here
// as #table=<address>&secret=<secret>.
const TABLE = 'hexmarch-table-server';
const sayTable = (t, bad) => { $('table-status').textContent = t; $('table-status').className = 'small' + (bad ? ' bad' : ''); };
const tableUrl = v => { try { const u = new URL(String(v).trim()); const local = u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  return (u.protocol === 'https:' || local) && !u.search && !u.hash ? (u.origin + u.pathname).replace(/\/+$/, '') : ''; } catch (e) { return ''; } };
const here = () => location.href.replace(/#.*$/, '');
const setupLink = url => `${url}/?return=${encodeURIComponent(here())}`;
async function showTable() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('table') && /^hxt_[\w-]{20,}$/.test(p.get('secret') || '') && tableUrl(p.get('table'))) {
    await kv('put', TABLE, { url: tableUrl(p.get('table')), secret: p.get('secret') });
    history.replaceState(null, '', location.pathname + location.search);
  }
  // Back from Discord's "add to server" page (shared server): #table-discord=added:<server> or error:<why>.
  const dcBack = p.get('table-discord');
  if (dcBack) {
    history.replaceState(null, '', location.pathname + location.search);
    if (dcBack.startsWith('added:')) sayTable(`Hexmarch joined ${dcBack.slice(6)}. Pick its channel when you deploy a campaign.`);
    else sayTable(dcBack.replace(/^error:/, 'Discord: '), true);
  }
  const t = await kv('get', TABLE).catch(() => null);
  $('table-none').hidden = !!t; $('table-some').hidden = !t;
  if (!t) return;
  const shared = !!t.table;
  $('table-link').href = shared ? t.url : setupLink(t.url);
  $('table-link').textContent = shared ? "Hexmarch's shared server" : t.url.replace(/^https:\/\//, '');
  const rows = $('table-rows');
  let r;
  try { r = await (await fetch(t.url + '/api', { method: 'POST', body: JSON.stringify({ action: 'check', secret: t.secret, ...(shared ? { table: t.table } : {}) }) })).json(); }
  catch (e) { rows.innerHTML = `<li class="bad">Couldn't reach it: ${esc(e.message)}</li>`; return; }
  if (!r.ok) { rows.innerHTML = `<li class="bad">${r.auth === false ? (shared ? "The server doesn't know this table any more. Press Forget and start a new one." : "It didn't accept this device's app secret. Open its page from this device, or make a new secret there.") : esc(r.error)}</li>`; return; }
  const gh = r.github || {}, dc = r.discord || {}, page = `<a href="${esc(setupLink(t.url))}" target="_blank" rel="noopener">its page</a>`;
  if (shared) {
    rows.innerHTML = '<li>✓ Your table is ready: campaigns you deploy are kept here for your players</li>'
      + (dc.ready ? `<li>✓ Hexmarch is in ${esc((dc.guilds || []).map(g => g.name).join(', '))} · <button class="quiet" data-discord>Add to another server</button></li>`
        : `<li>○ Discord <span class="muted">(optional)</span>: <button data-discord title="Opens Discord's own page: pick your server and press Authorize. Hexmarch says hello there when it arrives.">Add Hexmarch to my Discord</button></li>`);
    return;
  }
  rows.innerHTML = '<li>✓ Claimed by this device</li>'
    + (gh.ready ? `<li>✓ GitHub App <a href="${esc(gh.html_url)}" target="_blank" rel="noopener">${esc(gh.slug)}</a> · <a href="${esc(gh.install_url)}" target="_blank" rel="noopener">pick repositories</a></li>`
      : `<li>○ GitHub <span class="muted">(optional)</span>: ${gh.slug ? `<a href="${esc(gh.install_url)}" target="_blank" rel="noopener">pick the repositories</a> your app may write to` : `press Create my GitHub App on ${page}`}</li>`)
    + (dc.ready ? `<li>✓ Discord bot ${esc(dc.name)}, in ${esc((dc.guilds || []).map(g => g.name).join(', '))} · <a href="${esc(dc.invite)}" target="_blank" rel="noopener">add to another server</a></li>`
      : `<li>○ Discord: ${dc.app_id ? `<a href="${esc(dc.invite)}" target="_blank" rel="noopener">add ${esc(dc.name)} to your server</a>` : `paste your bot's token on ${page}`}</li>`);
}
$('table-start').addEventListener('click', async () => {
  $('table-start').disabled = true; sayTable('Starting your table…');
  try { await kv('put', TABLE, await tableCreate()); sayTable('Your table is ready.'); await showTable(); }
  catch (e) { sayTable(e.message || String(e), true); }
  $('table-start').disabled = false;
});
$('table-rows').addEventListener('click', async e => {
  if (!e.target.closest('button[data-discord]')) return;
  const t = await kv('get', TABLE).catch(() => null);
  if (!t) return;
  // In this window: Discord sends the referee straight back here.
  try { location.assign(await tableDiscordInvite(t, here())); } catch (x) { sayTable(x.message || String(x), true); }
});
$('table-url').addEventListener('input', () => { const u = tableUrl($('table-url').value); $('table-open').hidden = !u; if (u) $('table-open').href = setupLink(u); });
$('table-forget').addEventListener('click', async () => { await kv('put', TABLE, null); sayTable(''); showTable(); });
addEventListener('focus', () => showTable().catch(() => {}));

function refresh() { showTable().catch(e => say(e.message, true)); showCampaigns(); showStores(); }
refresh();
// The Companion used to live here, with an offline helper over the whole site; retire it (sw.js unregisters itself).
navigator.serviceWorker?.getRegistrations?.().then(rs => rs.forEach(r => { if (new URL(r.scope).pathname === location.pathname.replace(/[^/]*$/, '')) r.unregister(); })).catch(() => {});
