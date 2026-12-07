# E9 movement: scales and modes

In the game a mode is called an **exploration action** (Heph 2026-11-16); `movement.modeTerm` gives the apps that word. "Mode" stays the data name.

Heph's design (2026-11-15), rewritten to follow the E9 System Reference Handbook, Second Edition, pp. 12–15 (Heph 2026-12-07), as data for the Atlas's procedures. It is the source for E9's `travel` and `move` procedures (EVENTS_FORMAT.md in the data repo). Heph will word it as game rules separately. The numbers live in `rules.json` under `movement` and `time`.

## One speed for every scale

1x is **5 paces a round**. The same walker covers:

| Scale | Step | 1x covers |
| --- | --- | --- |
| Encounter | 6-second round | 5 paces (25 ft) |
| Exploration | 10-minute turn | 5 furlongs (2,500 ft) |
| Investigation (an exploration mode) | 10-minute turn | 100 ft (0.04x) |
| Narration (overland) | any step the referee picks: hour, watch, day, week | 3 miles an hour (4 leagues a 4-hour watch) |

Checked against the 2E handbook: move 5 paces a round (p. 26) and 4 leagues a 4-hour watch, two watches a day (p. 12). Both are 3 mi/h on a 5000-ft mile.

## Travel actions (2E pp. 12–13)

| Action | Roll | Speed | Notes |
| --- | --- | --- | --- |
| (none) | no roll | 1x | |
| Keep Watch | Alertness | 1x | when an encounter is rolled |
| Navigate | Survival vs orient, secret | 1x | each watch; nobody passes: lost |
| Pathfind | Survival vs traverse | 1x | only on difficult ground; anyone passes: that league at full speed |
| Sneak | Stealth vs hide | 0.5x | each league; all pass: the party surprises what it meets. Free for experts; others who sneak and do something else roll both one step harder |
| Forced March | save vs Death | 2x | exploration and narration; each watch, damage equal to level on a fail, harder after the first watch of a day |
| Dash | Agility | 4x | encounter; 20 paces a round, 10 encumbered (p. 26) |
| Investigate | Alertness vs investigate | 0.2x | exploration; 0.04x (100 ft a turn) in a dungeon |
| Lend Aid | none | 1x | experts: one ally gets one roll a step easier or one more action |

Climb/Swim/Maneuver is gone, and so are the footing roll, the on-course flag and the road-graded Forced March roll.

## Rules

- **How many actions** (p. 13). Experts take two travel actions at every level, everyone else one. Lend Aid uses one of an expert's two at levels 1–4; from level 5 it comes on top of them, and at level 9 the expert can help two allies (`freeFrom`, `targets` on the help mode).
- **Several actions.** The slowest action sets the character's speed. The party moves at its slowest member's speed, or splits into separate parties (separate Atlas markers).
- **Watches** (p. 12). A watch is 4 hours (`time.watch`). A party travels two watches a day safely; a third costs everyone a save vs Death or damage equal to half their level, and then a day of rest.
- **Encumbered** (p. 12). An encumbered party goes at half speed (`movement.encumbered`).
- **Terrain** is graded (ATLAS_FORMAT.md in the data repo, "Terrain traits"): orient, traverse, hide, investigate and view, each automatic, easy, normal, hard or impossible. Hard traverse is the handbook's difficult terrain: 0.5x, a league counting as two, and Pathfind can win it back. Automatic, easy and normal traverse are 1x with no roll; impossible stops travel on foot.
- **Bogged down** (p. 12) is the referee's call (difficult ground, heavy burdens, bad weather): everyone rolls Agility or Survival, all must pass, otherwise the party loses an hour and tries again.
- **Stand-ins until the Atlas reads characters.** Skill checks use the default 5+ on d6, saves 14+ on d20, and damage "equal to level" is 1.

## For the Atlas

- The Atlas works out each hex's traits (ruleset default, then the module's terrain type, then `hex_traits` per hex, then the campaign; a road makes orient and traverse automatic) and the party's `speed` from `movement`: each member's slowest applicable action times the traverse grade's speed, with `speed: 0` stopping the walk before that hex.
- `move` gets `mi`, `mph`, `speed`, `modes` and the five traits and passes {mi} ÷ (mph × speed) hours. On difficult ground anyone on Pathfind rolls Survival vs traverse, and a pass halves that time. With no party (the Atlas's dry runs) it rolls nothing and takes the slow way.
- `sight-range` answers miles by the hex's `view` grade (`movement.view_mi`).
- Not read yet by the Atlas, declared for it: member class and level (action slots, Lend Aid's `freeFrom` and `targets`, damage by level, save thresholds), Sneak's `freeFor` and `otherwiseHarder`, `movement.encumbered`, and a dungeon scale for Investigate's `speedAt`.

## Rolls along the way

| When | Who rolls | Combine | Outcome |
| --- | --- | --- | --- |
| Each watch while walking (`navigate-watch`) | everyone on Navigate: Survival vs orient, secret | any | anyone passes: on the way (navigators who failed disagree); all fail: lost, the next league goes to a d6 neighbour (`drift`, flag `lost`) |
| Each hour while walking (`straighten-hour`, first in the list) | nobody | | a lost party carries on from wherever it is: drift ends |
| Each watch of Forced March (`forced-march-watch`) | each marcher: save vs Death, hard after the first watch that day (flag `marched`) | each | a failure costs that member damage equal to level |
| Each watch while walking (`day-watches`) | everyone on the third watch of a day: save vs Death | each | damage equal to half level; a day of rest needed |
| Each league (`navigate` walks `move` then `sneak`) | everyone on Pathfind on difficult ground: Survival vs traverse | any | that league at full speed |
| Each league | everyone on Sneak: Stealth vs hide | all | all pass: flag `unseen` until the hour; a fail names who gave the party away |
| The referee's call (`bogged-down`, manual) | everyone: Agility vs traverse | all | a fail: an hour lost, try again |
| An encounter is rolled | everyone on Keep Watch: Alertness | any | not yet built (comes with encounters) |
| A turn spent investigating | each investigator: Alertness vs investigate | any | not yet built (comes with exploration turns) |

`e9-check` is the skill check by grade (automatic passes, easy keeps the better of 2d6, normal 1d6, hard keeps the worse of 2d6, impossible fails); `survival`, `agility`, `stealth` and `alertness` alias it. `e9-save` is the same on a d20 at 14+; `death` aliases it. Clock triggers run in list order at a shared boundary.
