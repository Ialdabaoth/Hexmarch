// node --test modules/tools/procedures.test.js
const test = require('node:test'), assert = require('node:assert');
const P = require('./procedures.js'), E9 = require('../e9-core/procedures/e9.json');
const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };  // rng values in [0, 1)
const MOD = { events: {
  triggers: [{ id: 'bog', on: 'manual', label: 'Bog', run: { table: 'bog-hazards' } }, { id: 'loop', on: 'manual', run: { call: 'loop' } }],
  tables: { 'bog-hazards': { die: 'd6', rows: [{ roll: [1, 3], text: 'Mist.' }, { roll: [4, 6], text: 'Mud.', call: 'mired', with: { threat: 'serious' } }] } },
  macros: { threat: ['minor', 'serious'] } },
  procedures: { e9: { format: 'hexmarch-procedures/1', rules: ['e9'], aliases: { mired: 'stuck' }, macros: { threat: { minor: { damage: 1 }, serious: { damage: '1d6' } } },
    procedures: { stuck: { params: ['threat'], steps: [{ text: 'The bog grips ({threat}).' }, { roll: '1d6', as: 'r' }, { branch: 'r', ranges: [{ roll: [1, 3], steps: [{ effect: 'damage', target: 'who', amount: '{threat.damage}', text: 'Hurt for {amount}.' }] }, { roll: [4, 6], steps: [{ effect: 'clock', n: 1, unit: 'hour', text: 'An hour lost.' }] }] }] },
      loop: { steps: [{ call: 'loop' }] } } } } };

test('travel and sight-range answer from e9-core', () => {
  const l = P.load('e9', [E9], null);
  assert.strictEqual(P.ask(l, 'sight-range', { view: 'automatic' }), 6);  // by the hex's view grade (terrain traits)
  assert.strictEqual(P.ask(l, 'sight-range', { terrain: 'unknown-type' }), 3);
  assert.strictEqual(P.ask(l, 'travel', { terrain: 'bog', road: '' }), undefined);  // retired by terrain traits
  assert.strictEqual(P.ask(P.load('acks', [E9], null), 'sight-range', { view: 'easy' }), undefined);  // not served
});

test('module procedures, aliases, macros and tables', () => {
  const l = P.load('e9', [E9], MOD);
  assert.deepStrictEqual(l.report, []);
  const e = P.run(l, l.triggers[0], { rng: seq(0.9, 0.0, 0.5) });  // d6 -> 6 (Mud), 1d6 -> 1 (hurt), damage 1d6 -> 4
  assert.deepStrictEqual(e.text, ['Mud.', 'The bog grips (serious).', 'Hurt for 4.']);
  assert.deepStrictEqual(e.effects, [{ effect: 'damage', target: 'who', amount: 4 }]);
  const e2 = P.run(l, l.triggers[0], { rng: seq(0.9, 0.9) });
  assert.strictEqual(e2.effects[0].effect, 'clock');
});

test('a loop stops at the depth limit', () => {
  const l = P.load('e9', [E9], MOD), e = P.run(l, l.triggers[1]);
  assert.ok(e.warnings.some(w => /deeper than 6/.test(w)));
});

test('the load report lists missing names and macros', () => {
  const l = P.load('mm', [E9], { events: { triggers: [{ id: 'x', on: 'manual', run: { call: 'ambush' } }], macros: { threat: ['deadly'] } } });
  assert.ok(l.report.some(w => /"ambush" is not a procedure of mm/.test(w)));
  assert.ok(l.report.some(w => /macro threat: "deadly"/.test(w)));
});

test('arithmetic in templates, walk, offers and previews', () => {
  const l = P.load('e9', [E9], null);
  assert.strictEqual(P.value('{mi} * {pace} / {mph}', { mi: 3, pace: 2, mph: 3 }), 2);
  assert.strictEqual(P.value('(1 + 2) * 3', {}), 9);
  assert.strictEqual(P.value('bog', {}), 'bog');
  assert.deepStrictEqual(P.offers(l, 'hex').map(o => o.name), ['navigate']);
  const seen = [];
  const e = P.run(l, 'navigate', { walk: (name, vars, sub, entry, stop) => { seen.push(stop); for (const mi of [3, 1.5]) seen.push(sub(name, { mi, mph: 3, to: 'x', traverse: 'easy', speed: 1 }).effects[0].hours); } });
  assert.deepStrictEqual(seen, ['queued', 1, 0.5]);
  assert.deepStrictEqual(e.warnings, []);
  assert.deepStrictEqual(P.rollsOf(l, 'navigate'), ['Pathfind: Survival vs traverse', 'Sneak: Stealth vs hide']);  // per league as it walks; Navigate's lost roll runs each watch
});

test('e9 movement: move times a hex by the party speed (e9-core movement.md)', () => {
  const l = P.load('e9', [E9], null);
  const hours = w => P.run(l, { id: 'm', run: { call: 'move', with: w } }, { rng: () => 0.5 }).effects.find(e => e.effect === 'clock').hours;
  const hex = { mi: 3, mph: 3, to: 'x' };
  assert.strictEqual(hours({ ...hex, traverse: 'automatic', speed: 1 }), 1);    // a league an hour
  assert.strictEqual(hours({ ...hex, traverse: 'automatic', speed: 2 }), 0.5);  // forced march
  assert.strictEqual(hours({ ...hex, traverse: 'easy', speed: 0.5 }), 2);       // sneaking
  assert.strictEqual(hours({ ...hex, traverse: 'hard', speed: 0.5 }), 2);       // difficult ground, nobody on Pathfind
  const e = P.run(l, { id: 'm', run: { call: 'move', with: { ...hex, speed: 1 } } }, { rng: () => 0.5 });
  assert.deepStrictEqual(e.rolls, []);  // roll-free, so the Atlas can dry-run it
});

test('each: a roll for every member in a mode, eased by Help, combined any/all/each', () => {
  // a talent check: d6 >= 4 passes at normal, >= 3 at easy, >= 5 at hard
  const R = { format: 'hexmarch-procedures/1', rules: ['t'], procedures: {
    survival: { params: ['vs', 'who'], steps: [{ roll: 'd6', as: 'd' }, { result: '{d}' }] },
    check: { params: ['vs', 'who'], steps: [{ roll: 'd6', as: 'd' }, { branch: 'd', ranges: [{ roll: [1, 2], steps: [{ result: { pass: false } }] }, { roll: [3, 6], steps: [{ result: { by: 'vs', of: { easy: { pass: true } }, else: { pass: false } } }] }] }] },
    lost: { params: ['orient'], steps: [{ each: 'navigate', roll: 'check', vs: '{orient}', combine: 'any', as: 'r', secret: true }, { branch: 'r', pass: [{ text: 'On course.' }], fail: [{ text: 'Lost.' }, { effect: 'halt' }] }] },
    march: { steps: [{ each: 'forced-march', roll: 'check', vs: 'normal', combine: 'each', as: 'r' }, { effect: 'damage', for: 'r.failed', amount: '1d6' }] },
    all: { steps: [{ each: '*', roll: 'check', vs: 'easy', combine: 'all', as: 'r' }, { branch: 'r', pass: [{ text: 'All across.' }], fail: [{ text: 'Bogged: {r.failed}.' }] }] } } };
  const l = P.load('t', [R], null);
  const party = [{ id: 'a', name: 'Ann', modes: ['navigate'] }, { id: 'b', name: 'Bo', modes: ['navigate', 'forced-march'], ease: { navigate: 1 } }, { id: 'c', name: 'Cy', modes: ['forced-march'] }];
  // Ann rolls vs normal (fails whatever she rolls here), Bo is helped from normal to easy and passes on 3+
  let e = P.run(l, 'lost', { party, vars: { orient: 'normal' }, rng: seq(0.9, 0.5) });
  assert.deepStrictEqual(e.rolls.filter(r => r.who).map(r => [r.who, r.vs, r.pass, r.secret]), [['Ann', 'normal', false, true], ['Bo', 'easy', true, true]]);
  assert.deepStrictEqual(e.text, ['On course.']);
  e = P.run(l, 'lost', { party, vars: { orient: 'normal' }, rng: seq(0.9, 0.0) });  // Bo rolls 1
  assert.deepStrictEqual(e.text, ['Lost.']); assert.strictEqual(e.effects[0].effect, 'halt');
  e = P.run(l, 'march', { party, rng: seq(0.0, 0.9, 0.5) });  // Bo fails (1), Cy fails at normal; damage per failed member
  assert.deepStrictEqual(e.effects.map(f => [f.target, f.effect]), [['Bo', 'damage'], ['Cy', 'damage']]);
  e = P.run(l, 'all', { party, rng: seq(0.9, 0.0, 0.9) });  // Bo rolls 1
  assert.deepStrictEqual(e.text, ['Bogged: Bo.']);
  assert.deepStrictEqual(P.rollsOf(l, 'lost'), ['check roll']);
  e = P.run(l, 'lost', { party: [], rng: seq(0.9) });  // nobody navigating: no success
  assert.deepStrictEqual(e.text, ['Lost.']);
});

test('walk passes "then" procedures to the map', () => {
  const R = { format: 'hexmarch-procedures/1', rules: ['t'], procedures: { go: { steps: [{ walk: 'move', then: ['lost'] }] }, move: { steps: [] }, lost: { steps: [{ roll: 'd6', label: 'lost check' }] } } };
  const l = P.load('t', [R], null); let got;
  P.run(l, 'go', { walk: (name, vars, sub, entry, stop, then) => { got = [name, stop, then, sub('lost', {}).rolls.length]; } });
  assert.deepStrictEqual(got, ['move', 'queued', ['lost'], 1]);
  assert.deepStrictEqual(P.rollsOf(l, 'go'), ['lost check']);
});

test('e9 checks and saves by grade, Pathfind on difficult ground, bogged down and forced march (e9-core movement.md, 2E pp. 12-13)', () => {
  const l = P.load('e9', [E9], null);
  assert.deepStrictEqual(l.report, []);
  const party = [{ id: 'a', name: 'Ann', modes: [] }, { id: 'b', name: 'Bo', modes: [] }];
  const bog = (traverse, ...xs) => P.run(l, 'bogged-down', { party, vars: { traverse }, rng: seq(...xs) });  // d6: 0.9 -> 6, 0.7 -> 5, 0.5 -> 4, 0.0 -> 1
  let e = bog('automatic', 0.0);
  assert.deepStrictEqual(e.effects, []);                          // no roll needed: everyone works free
  e = bog('normal', 0.7, 0.5);                                    // Ann 5 passes, Bo 4 fails at 5+: all must pass
  assert.deepStrictEqual(e.effects, [{ effect: 'clock', hours: 1 }]);
  assert.ok(/Bo could not get through/.test(e.text.join(' ')));
  e = bog('easy', 0.5, 0.7, 0.0, 0.9);                            // easy: Ann 4 then 5, Bo 1 then 6: both pass on the better die
  assert.deepStrictEqual(e.effects, []);
  e = bog('hard', 0.9, 0.5, 0.9, 0.9);                            // hard: Ann 6 then 4 fails on the worse die
  assert.deepStrictEqual(e.effects.map(f => f.effect), ['clock']);
  // Pathfind: on difficult (hard) ground, anyone passing Survival crosses it at normal speed
  const scouts = [{ name: 'Di', modes: ['pathfind'] }, { name: 'Ed', modes: [] }];
  const hours = (w, ps, ...xs) => P.run(l, { id: 'm', run: { call: 'move', with: { mi: 3, mph: 3, to: 'x', ...w } } }, { party: ps, rng: seq(...xs) }).effects.find(f => f.effect === 'clock').hours;
  assert.strictEqual(hours({ traverse: 'hard', speed: 0.5 }, scouts, 0.7), 1);  // Di 5 passes: back to a league an hour
  assert.strictEqual(hours({ traverse: 'hard', speed: 0.5 }, scouts, 0.5), 2);  // Di 4 fails: the slow way
  assert.strictEqual(hours({ traverse: 'hard', speed: 0.5 }, [], 0.9), 2);      // nobody on Pathfind
  e = P.run(l, { id: 'm', run: { call: 'move', with: { mi: 3, mph: 3, to: 'x', traverse: 'normal', speed: 1 } } }, { party: scouts, rng: seq(0.0) });
  assert.deepStrictEqual(e.rolls, []);                            // not difficult: no Pathfind roll
  // Forced March: save vs Death each watch (d20: 0.7 -> 15, 0.65 -> 14, 0.6 -> 13), harder after the first watch of the day
  const marchers = [{ name: 'Bo', modes: ['forced-march'] }, { name: 'Cy', modes: ['forced-march'] }, { name: 'Ed', modes: [] }];
  e = P.run(l, 'forced-march', { party: marchers, vars: { flags: {} }, rng: seq(0.7, 0.6) });
  assert.deepStrictEqual(e.rolls.filter(r => r.who).map(r => [r.who, r.vs]), [['Bo', 'normal'], ['Cy', 'normal']]);
  assert.deepStrictEqual(e.effects.map(f => [f.effect, f.target || f.name]), [['damage', 'Cy'], ['flag', 'marched']]);
  assert.strictEqual(e.effects[1].until, 'day');
  e = P.run(l, 'forced-march', { party: marchers, vars: { flags: { marched: true } }, rng: seq(0.65, 0.7, 0.9, 0.6) });
  assert.deepStrictEqual(e.rolls.filter(r => r.who).map(r => r.vs), ['hard', 'hard']);  // Bo 14 and 15 passes, Cy 19 then 13 fails
  assert.deepStrictEqual(e.effects.filter(f => f.effect === 'damage').map(f => f.target), ['Cy']);
});

test('e9 navigate (lost each watch), sneak each league, watches in a day, and their clock triggers', () => {
  const l = P.load('e9', [E9], null);
  assert.deepStrictEqual(l.report, []);
  const party = [{ id: 'a', name: 'Ann', modes: ['navigate', 'sneak'] }, { id: 'b', name: 'Bo', modes: ['navigate'] }];
  const lost = (orient, ...xs) => P.run(l, 'lost', { party, vars: { orient }, rng: seq(...xs) });
  let e = lost('normal', 0.5, 0.7);                               // Ann 4 fails, Bo 5 passes: anyone on Navigate is enough
  assert.ok(e.rolls.filter(r => r.who).every(r => r.secret));
  assert.deepStrictEqual(e.effects.map(f => [f.effect, f.dir]), [['drift', 0]]);
  assert.ok(/disagree/.test(e.text.join(' ')) && /Ann/.test(e.text.join(' ')));   // the navigators split
  e = lost('normal', 0.7, 0.9);
  assert.deepStrictEqual(e.text, []);                             // both agree
  e = lost('normal', 0.5, 0.0, 0.5);                              // both fail: lost, the next league goes to a d6 neighbour (4)
  assert.deepStrictEqual(e.text, ['Lost: the party strays into a neighbouring league (normal).']);
  assert.deepStrictEqual(e.effects.map(f => [f.effect, f.dir || f.name]), [['drift', 4], ['flag', 'lost']]);
  assert.deepStrictEqual(lost('automatic').effects.map(f => [f.effect, f.dir]), [['drift', 0]]);
  e = P.run(l, 'straighten', { vars: { flags: { lost: true } } });  // a league later it carries on from wherever it is
  assert.deepStrictEqual(e.effects.map(f => [f.effect, f.dir ?? f.value]), [['drift', 0], ['flag', false]]);
  assert.deepStrictEqual(P.run(l, 'straighten', { vars: { flags: {} } }).effects, []);
  const sneak = (...xs) => P.run(l, 'sneak', { party, vars: { hide: 'normal' }, rng: seq(...xs) });
  assert.deepStrictEqual(sneak(0.7).effects.map(f => [f.name, f.value, f.until]), [['unseen', true, 'hour']]);
  e = sneak(0.5);
  assert.deepStrictEqual(e.text, ['Ann gave the party away.']);
  assert.deepStrictEqual(P.run(l, 'sneak', { party: [{ name: 'Bo', modes: [] }], vars: { hide: 'normal' } }).effects, []);  // nobody sneaking
  const day = (flags, ...xs) => P.run(l, 'day-watches', { party, vars: { flags }, rng: seq(...xs) });
  assert.deepStrictEqual(day({}).effects.map(f => [f.name, f.until]), [['walked1', 'day']]);
  assert.deepStrictEqual(day({ walked1: true }).effects.map(f => [f.name, f.until]), [['walked2', 'day']]);
  e = day({ walked1: true, walked2: true }, 0.7, 0.6);            // a third watch: everyone saves vs Death, Bo 13 fails
  assert.deepStrictEqual(e.effects.map(f => [f.effect, f.target]), [['damage', 'Bo']]);
  assert.ok(/day of rest/.test(e.text.join(' ')));
  assert.deepStrictEqual(E9.triggers.map(t => [t.id, t.on, t.every && t.every.unit, t.run.call]), [['straighten-hour', 'clock', 'hour', 'straighten'], ['navigate-watch', 'clock', 'watch', 'lost'], ['forced-march-watch', 'clock', 'watch', 'forced-march'], ['day-watches', 'clock', 'watch', 'day-watches'], ['bogged-down', 'manual', undefined, 'bogged-down']]);
});

test('ruleset triggers load with the procedures, and "ease" picks whose Help counts for everyone', () => {
  const R = { format: 'hexmarch-procedures/1', rules: ['t'], triggers: [{ id: 'shift', on: 'clock', every: { n: 4, unit: 'hour' }, while: 'walking', auto: true, run: { call: 'footing' } }],
    procedures: { check: { params: ['vs', 'who'], steps: [{ result: { by: 'vs', of: { easy: { pass: true } }, else: { pass: false } } }] },
      footing: { steps: [{ each: '*', ease: 'maneuver', roll: 'check', vs: 'normal', combine: 'all', as: 'r' }] } } };
  const l = P.load('t', [R], { events: { triggers: [{ id: 'shift', on: 'manual', run: { call: 'footing' } }] } });
  assert.deepStrictEqual(l.triggers.map(t => [t.id, t.on]), [['shift', 'manual']]);  // the module's own id wins
  const l2 = P.load('t', [R], null); assert.strictEqual(l2.triggers[0].on, 'clock');
  const e = P.run(l2, 'footing', { party: [{ name: 'Ann', modes: [], ease: { maneuver: 1 } }, { name: 'Bo', modes: [] }] });
  assert.deepStrictEqual(e.rolls.map(r => [r.who, r.vs, r.pass]), [['Ann', 'easy', true], ['Bo', 'normal', false]]);
});

test('flags: "easier" and branching on a flag; drift and choose effects', () => {
  const R = { format: 'hexmarch-procedures/1', rules: ['t'], procedures: {
    check: { params: ['vs', 'who'], steps: [{ result: { by: 'vs', of: { easy: { pass: true } }, else: { pass: false } } }] },
    footing: { steps: [{ each: '*', roll: 'check', vs: 'normal', easier: 'flags.on-course', combine: 'each', as: 'r' },
      { effect: 'choose', for: 'r.failed', options: [{ label: 'Stuck', effects: [{ effect: 'clock', hours: 1 }] }, { label: 'Injured', effects: [{ effect: 'damage', amount: '1d6' }] }] }] },
    lost: { steps: [{ roll: 'check', vs: 'normal', easier: ['flags.on-course'], as: 'r' }, { branch: 'r', pass: [{ effect: 'flag', name: 'on-course', value: true, until: 'shift' }], fail: [{ effect: 'drift', dir: '1d6' }] }] },
    which: { steps: [{ branch: 'flags.on-course', pass: [{ text: 'On course.' }], fail: [{ text: 'Not sure.' }] }] } } };
  const l = P.load('t', [R], null), party = [{ name: 'Ann', modes: [] }, { name: 'Bo', modes: [] }];
  let e = P.run(l, 'footing', { party, vars: { flags: { 'on-course': true } } });
  assert.deepStrictEqual(e.rolls.map(r => [r.who, r.vs, r.pass]), [['Ann', 'easy', true], ['Bo', 'easy', true]]); assert.strictEqual(e.effects.length, 0);
  e = P.run(l, 'footing', { party, vars: { flags: {} } });
  assert.deepStrictEqual(e.effects.map(f => [f.effect, f.target, f.options.length]), [['choose', 'Ann', 2], ['choose', 'Bo', 2]]);
  e = P.run(l, 'lost', { vars: { flags: {} }, rng: seq(0.5) });
  assert.deepStrictEqual(e.effects, [{ effect: 'drift', dir: 4 }]);
  e = P.run(l, 'lost', { vars: { flags: { 'on-course': true } } });
  assert.deepStrictEqual(e.effects, [{ effect: 'flag', name: 'on-course', value: true, until: 'shift' }]);
  assert.deepStrictEqual(P.run(l, 'which', { vars: { flags: {} } }).text, ['Not sure.']);
  assert.deepStrictEqual(P.run(l, 'which', { vars: { flags: { 'on-course': true } } }).text, ['On course.']);
});

test('a roll table as a procedure: labelled rolls, a called result passed back, and a die-roller rng', () => {
  const f = { format: 'hexmarch-procedures/1', rules: ['mm'], procedures: {
    origin: { steps: [{ roll: '1d6', as: 'r', label: 'Origin' }, { branch: 'r', ranges: [
      { roll: [1, 5], steps: [{ result: { origin: 'human' } }] },
      { roll: [6, 6], steps: [{ call: 'fey', as: 'o' }, { result: { var: 'o' } }] }] }] },
    fey: { steps: [{ roll: '2d6', as: 'r', label: 'Fey origin' }, { branch: 'r', ranges: [
      { roll: [2, 11], steps: [{ result: { origin: 'elf' } }] },
      { roll: [12, 12], steps: [{ result: { origin: 'troll', choose: 'subtype' } }] }] }] } } };
  const l = P.load('mm', [f], null), die = xs => ({ die: () => xs.shift() });
  let e = P.run(l, 'origin', { rng: die([6, 6, 6]) });
  assert.deepStrictEqual(e.result, { origin: 'troll', choose: 'subtype' });
  assert.deepStrictEqual(e.rolls.map(r => [r.label, r.roll, r.total]), [['Origin', '1d6', 6], ['Fey origin', '2d6', 12]]);
  e = P.run(l, 'origin', { rng: die([3]) });
  assert.deepStrictEqual(e.result, { origin: 'human' });
  assert.strictEqual(P.run(l, 'origin', { rng: seq(0.99, 0.0, 0.5) }).result.origin, 'elf');  // a plain rng still works
});

test('keep lowest/highest dice, repeat, gain and roll again (starting spellbook)', () => {
  assert.strictEqual(P.dice('2d6kl1', seq(0.9, 0.2)).total, 2);  // 6 and 2: keeps 2
  assert.strictEqual(P.dice('4d6kh3', seq(0.0, 0.5, 0.9, 0.9)).total, 16);  // 1 4 6 6: keeps 4 6 6
  const lib = P.load('mm', [{ rules: ['mm'], procedures: {
    book: { steps: [{ repeat: '1d6', do: [{ call: 'spell' }] }] },
    spell: { steps: [{ roll: '1d6', as: 'c' }, { branch: 'c', ranges: [{ roll: [1, 5], steps: [{ gain: 'bolt-{c}' }] }, { roll: [6, 6], steps: [{ again: true }] }] }] },
    loop: { steps: [{ again: true }] } } }], null);
  // repeat 2; first spell 6 (again) then 3; second spell 1
  const e = P.run(lib, 'book', { rng: seq(0.2, 0.9, 0.4, 0.0) });
  assert.deepStrictEqual(e.gains, ['bolt-3', 'bolt-1']);
  assert.deepStrictEqual(e.warnings, []);
  const l = P.run(lib, 'loop', {});
  assert.match(l.warnings[0], /rolled again/);
});

test('a roll with "need" passes on the character threshold it reads', () => {
  const lib = P.load('mm', [{ rules: ['mm'], procedures: { song: { steps: [{ repeat: '{circle}', do: [{ roll: '1d6', need: '{me.charm}', label: 'Charm check' }] }] } } }], null);
  const e = P.run(lib, 'song', { rng: seq(0.9, 0.0), vars: { circle: 2, me: { charm: 4 } } });  // 6 then 1
  assert.deepStrictEqual(e.rolls.map((r) => [r.total, r.need, r.pass]), [[6, 4, true], [1, 4, false]]);
});

test('a roll the player may choose instead: options from the branch, run with ctx.chosen', () => {
  const book = { format: 'hexmarch-procedures/1', rules: ['mm'], procedures: {
    book: { steps: [{ roll: '2d6kl1', as: 'b', label: 'Book (1 Ars Aether, 2 Ars Momentum, 3 custom)' }, { branch: 'b', ranges: [
      { roll: [1, 1], steps: [{ gain: 'arcane-bolts' }] }, { roll: [2, 2], steps: [{ gain: 'fly' }] }, { roll: [3, 5], label: 'Custom', steps: [{ call: 'custom' }] }, { roll: [6, 6], label: 'Custom', steps: [{ call: 'custom' }] }] }] },
    custom: { steps: [{ roll: '1d6', as: 'n' }, { gain: 'sleep' }] },
    plain: { steps: [{ roll: '1d6' }] } } };
  const l = P.load('mm', [book], null);
  assert.deepStrictEqual(P.choices(l, 'book'), { as: 'b', options: [{ value: 1, label: 'Ars Aether' }, { value: 2, label: 'Ars Momentum' }, { value: 3, label: 'Custom' }] });  // the two Custom ranges are one choice
  assert.strictEqual(P.choices(l, 'plain'), null);
  assert.strictEqual(P.choices(l, 'nothing'), null);
  const e = P.run(l, 'book', { rng: seq(0.0), chosen: { b: 2 } });
  assert.deepStrictEqual(e.gains, ['fly']);
  assert.deepStrictEqual(e.rolls[0], { roll: '2d6kl1', total: 2, chosen: true, label: 'Book (1 Ars Aether, 2 Ars Momentum, 3 custom)' });
  // only the top procedure's roll is chosen; the custom book's own rolls still roll
  const c = P.run(l, 'book', { rng: seq(0.5), chosen: { b: 3, n: 6 } });
  assert.deepStrictEqual(c.gains, ['sleep']);
  assert.strictEqual(c.rolls[1].chosen, undefined);
});
