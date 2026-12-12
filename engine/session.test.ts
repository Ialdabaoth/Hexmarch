import { describe, expect, it } from 'vitest';
import { SessionError, finishSession, partyIn, sessionPage, sessionPath, startSession } from './session';
import { hasProcedure, proceduresFor, runProcedure } from './procedures';

const now = new Date('2026-12-12T20:00:00Z');
const state = () => ({
  format: 'hexmarch-campaign-state',
  revision: 4,
  parties: [
    { id: 'p-kells', name: 'Kells', session: { number: 2, open: false }, clock: { start: '3507-05-01', hours: 30 }, log: [] },
    { id: 'p-other', name: 'Other', session: { number: 0, open: false }, log: [] }
  ]
});
const hook = (text: string) => ({ proc: 'session.onstart', rolls: [], text: [text], warnings: [] });

describe('sessions', () => {
  it('starts the next session with the hook in a fresh log', () => {
    const s = startSession(state(), 'p-kells', hook('Hello'), now);
    const p = partyIn(s, 'p-kells')!;
    expect(p.session).toEqual({ number: 3, open: true });
    expect(p.log).toEqual([{ at: 30, ...hook('Hello') }]);
    expect(s.revision).toBe(5);
    expect(partyIn(s, 'p-other')!.session).toEqual({ number: 0, open: false });
  });

  it('refuses to start twice or a party that is not there', () => {
    const s = startSession(state(), 'p-kells', null, now);
    expect(() => startSession(s, 'p-kells', null, now)).toThrow(SessionError);
    expect(() => startSession(state(), 'p-none', null, now)).toThrow(SessionError);
  });

  it('finishes into a record and empties the log', () => {
    let s = startSession(state(), 'p-kells', null, now);
    s = { ...s, parties: (s.parties as { id: string }[]).map((p) => (p.id === 'p-kells' ? { ...p, log: [{ at: 31, proc: 'navigate' }] } : p)) };
    const { state: after, record } = finishSession(s, 'kells', 'p-kells', hook('Bye'), { began: '2026-12-12T18:00:00Z', recap: '  Home again. ' }, now);
    expect(partyIn(after, 'p-kells')!.session).toEqual({ number: 3, open: false });
    expect(partyIn(after, 'p-kells')!.log).toEqual([]);
    expect(record).toMatchObject({ format: 'hexmarch-session', campaign: 'kells', party: 'p-kells', number: 3, began: '2026-12-12T18:00:00Z', ended: now.toISOString(), recap: 'Home again.' });
    expect(record.log).toHaveLength(2);
    expect(sessionPath(record)).toBe('campaign/sessions/p-kells-3.json');
  });

  it('refuses to finish a session that is not in play', () => {
    expect(() => finishSession(state(), 'kells', 'p-kells', null, {}, now)).toThrow(SessionError);
  });

  it('links to the session page', () => {
    expect(sessionPage('https://x.test/', 'kells', 'p-kells')).toBe('https://x.test/?session=kells&party=p-kells');
  });
});

describe('session hooks', () => {
  const files = [
    { rules: ['e9'], procedures: { 'session.onfinish': { steps: [{ text: 'Ruleset end' }] } } },
    { rules: ['e9', 'mm'], procedures: { 'session.onstart': { steps: [{ text: 'Shared start' }] } } }
  ];
  it('runs a ruleset hook, and a module overrides it', () => {
    const lib = proceduresFor('e9', null, files);
    expect(hasProcedure(lib, 'session.onstart')).toBe(true);
    expect(runProcedure(lib, 'session.onfinish', () => 1).text).toEqual(['Ruleset end']);
    const mod = { procedures: { mine: { rules: ['e9'], procedures: { 'session.onfinish': { steps: [{ text: 'Module end' }] } } } } };
    expect(runProcedure(proceduresFor('e9', mod, files), 'session.onfinish', () => 1).text).toEqual(['Module end']);
  });
  it('a ruleset without hooks has none', () => {
    expect(hasProcedure(proceduresFor('mm', null, files), 'session.onfinish')).toBe(false);
  });
});
