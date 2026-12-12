// Start Session and End Session (Heph 2026-12-12): Hexmarch buttons, one party at a time. What has to be accounted for
// when a session starts or ends is the ruleset's: each ruleset may define the procedures "session.onstart" and
// "session.onfinish", and a module may override them (EVENTS_FORMAT.md, "Session hooks"). Whether there are adventures
// at all is the rules' business too (Materia Mundi's Venture Forth and Return Home), so the apps only know sessions.
//
// Starting a session numbers it and runs session.onstart into the party's fresh Events log. Ending it runs
// session.onfinish into that log, then moves the log out of the state file into the session's record
// (hexmarch-session/1, kept as sessions:<campaign> on this device until it is published), and empties the log.
import type { ProcedureEntry } from './procedures';

export const SESSION_FORMAT = 'hexmarch-session';
export const SESSION_VERSION = 1;
export const ON_START = 'session.onstart';
export const ON_FINISH = 'session.onfinish';

type State = Record<string, unknown>;
export interface SessionParty {
  id: string;
  name?: string;
  session?: { number?: number; open?: boolean };
  log?: unknown[];
  clock?: { start?: string; hours?: number };
  [k: string]: unknown;
}

// One finished session: what the party did, on its clock, and when it was played.
export interface SessionRecord {
  format: typeof SESSION_FORMAT;
  version: typeof SESSION_VERSION;
  campaign: string;
  party: string;
  partyName: string;
  number: number;
  // real-world times (ISO); began is missing when the session was started somewhere that didn't record it
  began?: string;
  ended: string;
  // the party's clock when the session ended
  clock?: { start?: string; hours?: number };
  // what the referee wrote for the record (their own words; nothing is generated)
  recap?: string;
  log: unknown[];
}

export class SessionError extends Error {}

const partiesOf = (s: State): SessionParty[] => (Array.isArray(s.parties) ? (s.parties as SessionParty[]) : []);
export function partyIn(s: State, id: string): SessionParty | null {
  return partiesOf(s).find((p) => p && p.id === id) ?? null;
}
export const sessionNumber = (p: SessionParty | null) => Math.max(0, Math.floor(Number(p?.session?.number) || 0));
export const sessionOpen = (p: SessionParty | null) => p?.session?.open === true;

function withParty(s: State, id: string, f: (p: SessionParty) => SessionParty, now: Date): State {
  const parties = partiesOf(s);
  if (!parties.some((p) => p?.id === id)) throw new SessionError(`There is no party "${id}" in this campaign.`);
  return { ...s, parties: parties.map((p) => (p?.id === id ? f(p) : p)), revision: (Number(s.revision) || 0) + 1, updated: now.toISOString() };
}

// A hook's entry goes in the log stamped with the party's clock, as the Atlas stamps its entries.
function stamped(p: SessionParty, e: ProcedureEntry): Record<string, unknown> {
  return { at: Number(p.clock?.hours) || 0, ...e };
}

// Opens the party's next session; `hook` is session.onstart's entry, if the ruleset has one.
export function startSession(s: State, id: string, hook: ProcedureEntry | null = null, now = new Date()): State {
  const p = partyIn(s, id);
  if (sessionOpen(p)) throw new SessionError(`${p?.name || id} is already in session ${sessionNumber(p)}.`);
  return withParty(s, id, (q) => ({ ...q, session: { number: sessionNumber(q) + 1, open: true }, log: hook ? [stamped(q, hook)] : [] }), now);
}

// Closes the party's session; `hook` is session.onfinish's entry. Returns the new state and the session's record.
export function finishSession(
  s: State,
  campaign: string,
  id: string,
  hook: ProcedureEntry | null = null,
  opts: { began?: string; recap?: string } = {},
  now = new Date()
): { state: State; record: SessionRecord } {
  const p = partyIn(s, id);
  if (!p || !sessionOpen(p)) throw new SessionError(`${p?.name || id} has no session in play.`);
  const log = [...(Array.isArray(p.log) ? p.log : []), ...(hook ? [stamped(p, hook)] : [])];
  const recap = opts.recap?.trim();
  const record: SessionRecord = {
    format: SESSION_FORMAT,
    version: SESSION_VERSION,
    campaign,
    party: id,
    partyName: String(p.name || id),
    number: sessionNumber(p),
    ...(opts.began ? { began: opts.began } : {}),
    ended: now.toISOString(),
    ...(p.clock ? { clock: { ...p.clock } } : {}),
    ...(recap ? { recap } : {}),
    log
  };
  const state = withParty(s, id, (q) => ({ ...q, session: { number: sessionNumber(q), open: false }, log: [] }), now);
  return { state, record };
}

// Where the record goes in the campaign's files (MODULE_FORMAT.md section 7).
export const sessionPath = (r: Pick<SessionRecord, 'party' | 'number'>) => `campaign/sessions/${r.party}-${r.number}.json`;

export function readSessionRecords(v: unknown): SessionRecord[] {
  return Array.isArray(v) ? (v as SessionRecord[]).filter((r) => r && r.format === SESSION_FORMAT && typeof r.party === 'string') : [];
}

// Hexmarch's session page for one campaign: <site>/?session=<campaign id>&party=<id>. `site`: the site's root, ending in '/'.
export function sessionPage(site: string, campaign: string, party?: string): string {
  const q = new URLSearchParams({ session: campaign });
  if (party) q.set('party', party);
  return `${site}?${q}`;
}
