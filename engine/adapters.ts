// Store adapters: where Publish puts campaign.json and snapshot.json, so the referee no longer uploads them by hand
// (Integration sprint 0.6.X; WORKFLOWS.md "Services and adapters", job Store). Free services only.
//
//   manual       the referee downloads both files and uploads them to a static folder (the old way, kept as fallback)
//   github       the referee's own public GitHub repo, written through the GitHub API with a fine-grained token that
//                may only change that one repo; players read the files from raw.githubusercontent.com (no Pages setup)
//   gitlab       the same on GitLab (Heph 2026-11-17: a GitLab-specific adapter, not git over a proxy that would see the
//                key): a public project written through the Files API with a fine-grained personal access token;
//                players read through the API's raw-file address, which other sites may read (gitlab.com's /-/raw/ may not)
//   table        the referee's own table server (table.ts, Heph 2026-12-11: "having the worker distribute to the
//                players feels ideal"): it keeps the files and serves them at <worker>/c/<campaign>/<file>; no GitHub
//   apps-script  the referee's own Google Apps Script web app (script below), which keeps the files in a Drive folder
//                of theirs and serves them back; no Google Cloud project or OAuth client (WORKFLOWS.md, Heph 2026-11-08)
//
// The referee half signs in (a token or the script's key); the player half only ever fetches URLs. The secret is
// kept apart from the campaign record (key "publish-secret:<id>") so it never travels in links between apps.

import { PublishError, type Services } from './publish';
import { tablePublish, tableUrl } from './table';

export type StoreKind = 'table' | 'manual' | 'github' | 'gitlab' | 'apps-script';

export interface GithubStore {
  kind: 'github';
  owner: string;
  repo: string;
  branch: string;
  // A folder inside the repo, '' for its root; one repo can hold several campaigns.
  dir: string;
  // 'table': Scribe asks the referee's table server (table.ts) for a 1-hour publish key each time, instead of using
  // a pasted token.
  via?: 'table';
}
export interface GitlabStore {
  kind: 'gitlab';
  // https://gitlab.com, or the address of a GitLab someone runs themselves.
  host: string;
  // The project's path, "user/name" (or "group/subgroup/name").
  project: string;
  branch: string;
  dir: string;
}
export interface AppsScriptStore {
  kind: 'apps-script';
  // The web app's /exec address.
  url: string;
}
export interface TableStore {
  kind: 'table';
  // The table server's address, without a trailing slash; the app secret stays on the device (TABLE_SERVER).
  url: string;
  campaign: string;
  // The table on the shared Hexmarch server; absent on a referee's own server.
  table?: string;
}
export interface ManualStore {
  kind: 'manual';
  folder: string;
}
export type Store = TableStore | ManualStore | GithubStore | GitlabStore | AppsScriptStore;

const FILES = ['campaign.json', 'snapshot.json'] as const;
export type FileName = (typeof FILES)[number];

const slug = (s: string) => /^[A-Za-z0-9._-]+$/.test(s);

// "owner/repo" or a github.com address, plus an optional folder.
export function githubStore(repo: string, dir = '', branch = 'main', via?: 'table'): GithubStore {
  const m = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '').split('/');
  if (m.length !== 2 || !slug(m[0]) || !slug(m[1])) throw new PublishError('Give the repository as owner/name, for example heph/kells-1422.');
  const d = dir.trim().replace(/^\/+|\/+$/g, '');
  if (d && !d.split('/').every(slug)) throw new PublishError('The folder may hold only letters, numbers, dots, dashes and underscores.');
  const b = branch.trim() || 'main';
  if (!/^[A-Za-z0-9._/-]+$/.test(b)) throw new PublishError("That branch name won't work.");
  return { kind: 'github', owner: m[0], repo: m[1], branch: b, dir: d, ...(via ? { via } : {}) };
}

// "user/name" or a project's address on GitLab, plus an optional folder; `host` for a GitLab other than gitlab.com.
export function gitlabStore(project: string, dir = '', branch = 'main', host = 'https://gitlab.com'): GitlabStore {
  let h: URL;
  try {
    h = new URL(host.trim() || 'https://gitlab.com');
  } catch {
    throw new PublishError("The GitLab address isn't a web address.");
  }
  if (h.protocol !== 'https:') throw new PublishError('The GitLab address must start with https://.');
  const origin = h.origin;
  let path = project.trim();
  if (path.startsWith(origin + '/')) path = path.slice(origin.length + 1);
  path = path.replace(/^https?:\/\/[^/]+\//, '').replace(/\.git$/, '').replace(/\/-\/.*$/, '').replace(/\/+$/, '');
  const m = path.split('/');
  if (m.length < 2 || !m.every(slug)) throw new PublishError('Give the project as username/name, for example heph/kells-1422.');
  const d = dir.trim().replace(/^\/+|\/+$/g, '');
  if (d && !d.split('/').every(slug)) throw new PublishError('The folder may hold only letters, numbers, dots, dashes and underscores.');
  const b = branch.trim() || 'main';
  if (!/^[A-Za-z0-9._/-]+$/.test(b)) throw new PublishError("That branch name won't work.");
  return { kind: 'gitlab', host: origin, project: m.join('/'), branch: b, dir: d };
}

const glPath = (store: GitlabStore, name: string) => `${store.dir ? store.dir + '/' : ''}${name}`;
const glApi = (store: GitlabStore) => `${store.host}/api/v4/projects/${encodeURIComponent(store.project)}`;

export function tableStore(url: string, campaign: string, table?: string): TableStore {
  const u = tableUrl(url);
  if (!u) throw new PublishError('Set up your table server first.');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(campaign) || campaign.includes('..')) throw new PublishError("This campaign's id won't work as an address on your table server.");
  return { kind: 'table', url: u, campaign, ...(table && /^[a-z0-9]{12}$/.test(table) ? { table } : {}) };
}

export function appsScriptStore(url: string): AppsScriptStore {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    throw new PublishError("That isn't a web address.");
  }
  if (u.protocol !== 'https:' || u.hostname !== 'script.google.com' || !/\/exec$/.test(u.pathname))
    throw new PublishError('Use the web app address Apps Script gives you when you deploy: https://script.google.com/macros/s/…/exec');
  return { kind: 'apps-script', url: u.origin + u.pathname };
}

// Where players read each file.
export function fileUrl(store: Store, name: FileName): string {
  switch (store.kind) {
    case 'table':
      return `${store.url}${store.table ? '/t/' + store.table : ''}/c/${encodeURIComponent(store.campaign)}/${name}`;
    case 'manual':
      return new URL(name, store.folder.replace(/\/?$/, '/')).href;
    case 'github':
      return `https://raw.githubusercontent.com/${store.owner}/${store.repo}/${store.branch}/${store.dir ? store.dir + '/' : ''}${name}`;
    case 'gitlab':
      return `${glApi(store)}/repository/files/${encodeURIComponent(glPath(store, name))}/raw?ref=${encodeURIComponent(store.branch)}`;
    case 'apps-script':
      return `${store.url}?file=${name}`;
  }
}

// The addresses the pointer and invitations carry. `folder` stays for the Manual adapter and as a label.
export function servicesFor(store: Store, post = ''): Services & { store: Store } {
  const p = post.trim();
  if (p && !/^https:\/\//.test(p)) throw new PublishError('The post URL must be a web address (https).');
  const read = fileUrl(store, 'snapshot.json');
  // GitLab's raw addresses end in ?ref=, so its label is the folder as people see it on GitLab.
  const folder = store.kind === 'gitlab' ? `${store.host}/${store.project}/-/tree/${store.branch}${store.dir ? '/' + store.dir : ''}` : read.replace(/snapshot\.json$/, '');
  return { folder, read, post: p, pointer: fileUrl(store, 'campaign.json'), store };
}



const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

export const fileText = (data: unknown) => JSON.stringify(data, null, 1) + '\n';

async function failure(res: Response, what: string): Promise<PublishError> {
  let detail = '';
  try {
    detail = ((await res.json()) as { message?: string; error?: string }).message ?? '';
  } catch {
    // not JSON
  }
  if (res.status === 401) return new PublishError(`${what}: the token was refused. Make a new one (it may have expired).`);
  if (res.status === 403 || res.status === 404)
    return new PublishError(`${what}: GitHub said ${res.status}${detail ? ` (${detail})` : ''}. Check the repository name, and that the token may change its contents.`);
  return new PublishError(`${what}: GitHub said ${res.status}${detail ? ` (${detail})` : ''}.`);
}

const ghHeaders = (token: string) => ({ Authorization: `Bearer ${token.trim()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });

// Before writing, checks in plain words that the repository is there, public, and has the branch (Heph 2026-11-10:
// the GitHub setup has to work for someone who has never used GitHub). A brand-new repository has no commits and so
// no branch yet; `empty` tells githubPut to let GitHub make the default branch with the first file.
export async function checkGithub(store: GithubStore, token: string, f: typeof fetch = fetch): Promise<{ empty: boolean }> {
  const headers = ghHeaders(token);
  const base = `https://api.github.com/repos/${store.owner}/${store.repo}`;
  const name = `${store.owner}/${store.repo}`;
  let repo: Response;
  try {
    repo = await f(base, { headers, cache: 'no-store' });
  } catch {
    throw new PublishError("Couldn't reach GitHub. Check your connection and try again.");
  }
  if (repo.status === 401) throw new PublishError('GitHub refused the key. Make a new one (it may have expired) and paste it again.');
  if (repo.status === 404 || repo.status === 403)
    throw new PublishError(`GitHub doesn't know the repository ${name}, or your key can't see it. Check your username and the repository name, and that you picked this repository when you made the key.`);
  if (!repo.ok) throw await failure(repo, 'Checking the repository');
  const info = (await repo.json()) as { private?: boolean; default_branch?: string };
  if (info.private) throw new PublishError(`The repository ${name} is private, so players can't read it. On GitHub, open it, then Settings › Change visibility › Make public.`);
  const branch = await f(`${base}/branches/${encodeURIComponent(store.branch)}`, { headers, cache: 'no-store' });
  if (branch.ok) return { empty: false };
  if (branch.status !== 404) throw await failure(branch, 'Checking the branch');
  const commits = await f(`${base}/commits?per_page=1`, { headers, cache: 'no-store' });
  if (commits.status === 409 && store.branch === (info.default_branch ?? 'main')) return { empty: true };
  throw new PublishError(`The repository ${name} has no branch called ${store.branch}. Leave Branch as ${info.default_branch ?? 'main'} unless you know you need another.`);
}

// Writes both files in one commit's worth of calls (one call per file: the Contents API).
async function githubPut(store: GithubStore, token: string, files: Record<FileName, unknown>, message: string, f: typeof fetch): Promise<void> {
  const headers = ghHeaders(token);
  let { empty } = await checkGithub(store, token, f);
  for (const name of FILES) {
    const path = `${store.dir ? store.dir + '/' : ''}${name}`;
    const api = `https://api.github.com/repos/${store.owner}/${store.repo}/contents/${path}`;
    let sha: string | undefined;
    if (!empty) {
      const had = await f(`${api}?ref=${encodeURIComponent(store.branch)}`, { headers, cache: 'no-store' });
      if (!had.ok && had.status !== 404) throw await failure(had, `Reading ${name}`);
      sha = had.ok ? ((await had.json()) as { sha?: string }).sha : undefined;
    }
    const res = await f(api, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, content: b64(fileText(files[name])), ...(empty ? {} : { branch: store.branch }), ...(sha ? { sha } : {}) })
    });
    if (res.status === 403 || res.status === 404)
      throw new PublishError(`Your key can't save to ${store.owner}/${store.repo}. Make a new key with Contents set to Read and write for this repository.`);
    if (!res.ok) throw await failure(res, `Writing ${name}`);
    empty = false;
  }
}

const glHeaders = (token: string) => ({ 'PRIVATE-TOKEN': token.trim() });

async function glFailure(res: Response, what: string): Promise<PublishError> {
  let detail = '';
  try {
    const b = (await res.json()) as { message?: unknown; error?: unknown };
    detail = typeof b.message === 'string' ? b.message : typeof b.error === 'string' ? b.error : '';
  } catch {
    // not JSON
  }
  return new PublishError(`${what}: GitLab said ${res.status}${detail ? ` (${detail})` : ''}.`);
}

// Before writing, checks in plain words that the project is there, public, and has the branch, as checkGithub does.
// A brand-new project with no files has no branch yet; `empty` lets the first file make it.
export async function checkGitlab(store: GitlabStore, token: string, f: typeof fetch = fetch): Promise<{ empty: boolean }> {
  const headers = glHeaders(token);
  let res: Response;
  try {
    res = await f(glApi(store), { headers, cache: 'no-store' });
  } catch {
    throw new PublishError("Couldn't reach GitLab. Check your connection and try again.");
  }
  if (res.status === 401) throw new PublishError('GitLab refused the key. Make a new one (it may have expired) and paste it again.');
  if (res.status === 403) throw new PublishError(`Your key can't see the project ${store.project}. Make a new key with Project: Read and Repository: Create, Read and Update for this project.`);
  if (res.status === 404) throw new PublishError(`GitLab doesn't know the project ${store.project}, or your key can't see it. Check your username and the project name.`);
  if (!res.ok) throw await glFailure(res, 'Checking the project');
  const info = (await res.json()) as { visibility?: string; default_branch?: string | null; empty_repo?: boolean };
  if (info.visibility && info.visibility !== 'public')
    throw new PublishError(`The project ${store.project} isn't public, so players can't read it. On GitLab, open it, then Settings › General › Visibility, project features, permissions › Project visibility: Public, and Save changes.`);
  if (info.empty_repo) return { empty: true };
  const branch = await f(`${glApi(store)}/repository/branches/${encodeURIComponent(store.branch)}`, { headers, cache: 'no-store' });
  if (branch.ok) return { empty: false };
  if (branch.status !== 404) throw await glFailure(branch, 'Checking the branch');
  throw new PublishError(`The project ${store.project} has no branch called ${store.branch}. Leave Branch as ${info.default_branch ?? 'main'} unless you know you need another.`);
}

// One call per file through the Files API: POST makes a file, PUT replaces one.
async function gitlabPut(store: GitlabStore, token: string, files: Record<FileName, unknown>, message: string, f: typeof fetch): Promise<void> {
  const headers = glHeaders(token);
  const { empty } = await checkGitlab(store, token, f); // an empty project has neither file, so both are made
  for (const name of FILES) {
    const api = `${glApi(store)}/repository/files/${encodeURIComponent(glPath(store, name))}`;
    let had = false;
    if (!empty) {
      const head = await f(`${api}?ref=${encodeURIComponent(store.branch)}`, { method: 'HEAD', headers, cache: 'no-store' });
      if (!head.ok && head.status !== 404) throw await glFailure(head, `Reading ${name}`);
      had = head.ok;
    }
    const res = await f(api, {
      method: had ? 'PUT' : 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch: store.branch, encoding: 'base64', content: b64(fileText(files[name])), commit_message: message })
    });
    if (res.status === 401 || res.status === 403)
      throw new PublishError(`Your key can't save to ${store.project}. Make a new key with Repository: Create, Read and Update for this project.`);
    if (!res.ok) throw await glFailure(res, `Writing ${name}`);
  }
}

// Apps Script answers a POST with a redirect to googleusercontent.com, which fetch follows. A text/plain body keeps
// the browser from sending a preflight request, which Apps Script can't answer.
async function appsScriptPut(store: AppsScriptStore, key: string, files: Record<FileName, unknown>, f: typeof fetch): Promise<void> {
  let res: Response;
  try {
    res = await f(store.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'publish', key: key.trim(), files: Object.fromEntries(FILES.map((n) => [n, fileText(files[n])])) })
    });
  } catch {
    throw new PublishError("Couldn't reach your Apps Script. Check that it is deployed with access for Anyone.");
  }
  let out: { ok?: boolean; error?: string } = {};
  try {
    out = await res.json();
  } catch {
    throw new PublishError("Your Apps Script answered, but not as Hexmarch's script does. Deploy the script Scribe gives you, with access for Anyone.");
  }
  if (!out.ok) throw new PublishError(out.error === 'key' ? "Your Apps Script didn't accept the key. Copy the key from the script's KEY line again." : `Your Apps Script said: ${out.error ?? 'no'}`);
}

// Puts both files where players read them. Returns false for the Manual adapter, whose files the referee uploads.
export async function upload(store: Store, secret: string, files: Record<FileName, unknown>, message = 'Publish campaign', f: typeof fetch = fetch): Promise<boolean> {
  if (store.kind === 'manual') return false;
  if (store.kind === 'table') {
    if (!secret.trim()) throw new PublishError('Set up your table server in Hexmarch from this device first.');
    await tablePublish({ url: store.url, secret, ...(store.table ? { table: store.table } : {}) }, store.campaign, files, f);
    return true;
  }
  if (!secret.trim()) throw new PublishError(store.kind === 'github' ? 'Paste your GitHub key first.' : store.kind === 'gitlab' ? 'Paste your GitLab key first.' : "Paste your script's key first.");
  if (store.kind === 'github') await githubPut(store, secret, files, message, f);
  else if (store.kind === 'gitlab') await gitlabPut(store, secret, files, message, f);
  else await appsScriptPut(store, secret, files, f);
  return true;
}

// A fresh key for a new Apps Script: the referee pastes it into the script's KEY line.
export function newKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

// The referee's Apps Script (Code.gs). Deployed as a web app, executing as the referee, with access for Anyone.
// GET ?file=campaign.json|snapshot.json serves a published file; POST {action:'publish', key, files} replaces them.
// Files live in the Drive folder "Hexmarch campaigns/<script id>". A later version adds join requests (the post URL).
export function appsScriptCode(key: string): string {
  return `// Hexmarch publisher: keeps your campaign's published files in your Google Drive and serves them to players.
// Licence CC BY 4.0. Deploy > New deployment > Web app: Execute as Me, Who has access: Anyone.
const KEY = '${key}';
const FILES = ['campaign.json', 'snapshot.json'];

function folder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('folder');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const top = DriveApp.getFoldersByName('Hexmarch campaigns');
  const parent = top.hasNext() ? top.next() : DriveApp.createFolder('Hexmarch campaigns');
  const f = parent.createFolder(ScriptApp.getScriptId());
  props.setProperty('folder', f.getId());
  return f;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const name = e && e.parameter && e.parameter.file;
  if (FILES.indexOf(name) < 0) return json_({ ok: true, app: 'hexmarch-publisher', version: 1 });
  const it = folder_().getFilesByName(name);
  if (!it.hasNext()) return json_({ ok: false, error: 'missing' });
  return ContentService.createTextOutput(it.next().getBlob().getDataAsString('UTF-8')).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'not JSON' }); }
  if (body.key !== KEY) return json_({ ok: false, error: 'key' });
  if (body.action !== 'publish') return json_({ ok: false, error: 'unknown action' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const f = folder_();
    FILES.forEach(function (name) {
      const text = body.files && body.files[name];
      if (typeof text !== 'string') return;
      const it = f.getFilesByName(name);
      if (it.hasNext()) it.next().setContent(text);
      else f.createFile(name, text, 'application/json');
    });
  } finally {
    lock.releaseLock();
  }
  return json_({ ok: true });
}
`;
}
