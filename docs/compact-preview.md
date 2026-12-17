# The Compact: Cinderhold campaign

One switch in code turns the whole feature on or off: `COMPACT_ENABLED` in
`shared/compact-entry.ts`. The API route and both client entry points read
it, so they cannot disagree, and nothing needs to be set in Railway. It is
**on**: merging this branch to `main` releases the story. Set it to `false`
before merging if the story should stay unreleased; Vite then drops the
Compact chunks and the API answers 404.

The server also honours `COMPACT_STORY_PREVIEW=0` as an optional kill
switch for the API only (the e2e flag-off check uses it). It is never
required.

The client build folds `COMPACT_ENABLED` into a literal
(`import.meta.env.VITE_COMPACT_ENABLED` in `vite.config.ts`) because an
imported constant does not let Rollup drop lazy chunks. That name is not an
environment variable; setting it does nothing.

## Size

The fixed scenes live in `shared/compact-script.ts`. The server reads that
module as written. The client build ships the same values, unchanged, as one
content-addressed JSON asset (`shinobij.client/scripts/compact-script-json.ts`),
and the casebook waits for `compactScriptReady()` before it renders. The
world-map field contact reads no scene, so it does not wait.
Edit the words in `compact-script.ts`; the asset follows. The rest of the
feature takes the 70 KiB `COMPACT_JS_CSS_FAIL_BYTES` step in
`scripts/check-build-size.mjs`.

## Playing the story

Open **Logbook → The Compact**. The closed card doesn't load the reader,
map or combat interface. Opening a case or resuming a fight loads them on
demand. A new player can read an optional Academy
dispatch after the introductory scenes. Remember the broken seal or the
changed name. Missing this scene does not cost a chapter; Ritsu has an
alternate introduction. A veteran opens the same chapters in order without
leveling up again. Use a contact on the world map or the casebook while in
the correct sector. The server verifies location and travel.

| Level | Personal objective |
| --- | --- |
| Academy | Read the wrong dispatch, or skip it. |
| 15 | Meet and duel Ritsu at Northroad Saddle (59). Question, release or turn the courier. |
| 25 | Compare two independent accounts of the empty wagons. |
| 35 | Return to the wagon in Ashbrook Hills (60). Hear Ritsu out or call for a rematch. |
| 50 | Enter the outpost at Cinder Foothills (58), confront Kat, get out and decide whose name goes in the report. |
| 65 | Find the signatures behind the order. Each part of the case has two sources. |
| 75 | Decide whether to protect the families or keep the evidence. |
| 85 | Optionally speak to Ritsu. Scout the compound, copy the plans and extract. |
| 100 | Confront Kuroto and extract before the closing conversation. Choices determine ally, enemy or truce. |

The story journal replays finished scenes without spending a favor, starting
combat or changing decisions. Read the aftermath to move on. A character
below the next level can come back later. No story or board action replaces
the village campaign.

## Inside a hideout

The front route is always available. The quieter route may require a
specific clue or a one-use favor. Arrow keys and the touch pad move one
tile at a time. Check the watch, alarm, patrol and extraction sites.
Alert advances through Quiet, Suspicious and Lockdown from actions, not
reading time. Lockdown can change the escape route, not seal the player
inside. Winning a fight is not extraction.

| Ruler | Operation | Signature |
| --- | --- | --- |
| Caldera Oath · Kuroto | War Compound | Interrupt Furnace Break with enough damage or a stun. |
| The Iron Seal · Renji | Iron Citadel | Taijutsu and Bukijutsu exploit Seam Guard. |
| The Census · Virath | Hidden Sanctuary | Survive the stronger strikes while Decoy Lights burns Virath’s health. |

The map uses the shared dungeon floor generator, painted underground
terrain, patrol rules and walkable anchors. The normal solo arena resolves
the fight. It does **not** settle ordinary PvE, clan, raid or dungeon
rewards. There is no entry charge, PvP score, XP, wallet, achievement,
mastery, inventory or quest payout. Ritsu is a story contact, not a seeded
villager. Faction labels do not rename existing clans.

## Shared operations and recovery

After the closing conversation, open the current operation brief. Confirm
who, where and a way inside. Each has an alternate source without a
random drop or mandatory informant. An optional encounter can change a
route or patrol. Extract to support a challenger or undermine the ruler
without supporting either challenger.

- The weekly review rolls over Monday at 00:00 UTC on the next interaction.
  The first qualifying extraction per normalized account counts. With no
  qualifying extraction the ruler stays. Otherwise support decides between
  the challengers; ties go to the one out of office longest, then stable
  faction order. The personal story does not reset.
- A run keeps its ruler, floor and cutoff. A late finish cannot change the
  settled review. A second extraction is practice, not another vote.
- Reopen the case after a disconnect. Resume the same fight, settle its
  outcome or recover the checkpoint if it expired. A pending disposition
  waits for the player. A failed run keeps decisions and confirmed clues.
  A missing reply after extraction is safe to retry: the character receipt,
  review and one-account marker are written together.
- The character owns a versioned, server-controlled `compactCase`. Ordinary
  save uploads cannot replace it. Leave unsupported case formats untouched.
  If rolling back, let players exit battles first, set `COMPACT_ENABLED`
  to false and retain case and review records. Do not edit live clan keys.
- A fight is started by committing the case's pointer, then writing the
  session. For the first 15 seconds a pointer without a session counts as
  "starting", not lost, so a second tab cannot reset it and leave an
  orphaned fight behind.

### Layout and recovery contract

Layout version 1 is immutable. Each run records its clan, seed, commander,
route and position, and review rollover keeps the same version-1 floor.
Collision, anchors and rendering currently resolve from that version's
checked-in clan definitions, not a serialized floor. **Do not edit a live
layout or its generator in place.** For future changes retain v1 generation
and rendering for in-flight runs and dispatch by a new layout version, or
migrate at an explicit, tested safe checkpoint with the old clues intact.

The floors come from the shared Hollow Gate generator, so a Hollow Gate
change can move them. `shared/compact-hideout-layout.v1.json` freezes all
three version-1 maps (walls, rooms, terrain, anchors, patrol lane and
furniture), and `shared/compact-hideout-layout.test.ts` fails if the live
generator drifts from it. Never regenerate the fixture to make that test
pass; read the instructions at the top of the test.

A case read only includes a character when the requested local revision
differs. That snapshot uses the normal versioned character reconciler, so
Refresh case can restore a map contact without replacing pending edits.
An active fight reopens only with its own live battle marker. Resume can
restore a missing marker but must never replace a different fight.

## Local checks

From the repository root with the normal dependencies installed:

```sh
node --import tsx --import ./scripts/test-asset-hooks.mjs --test shared/compact*.test.ts api/story/compact*.test.ts
npm run build
cd shinobij.client
npm run test:e2e:compact -- --project=compact-desktop
npm run test:e2e:compact -- --project=compact-mobile
```

CI runs the same two commands in the `e2e-compact` job. Run each project as
its own command: every spec registers a fresh player, and one server's
per-IP register budget (25 per 15 minutes) fits one project, not both.
Specs share one weekly review on that server, so compare review counts
against the count before the step under test, never against zero. Use
`-g '<title>'` for one case. Other focused titles
cover the Academy, lost acknowledgements, two tabs, a returning player, a
world contact, default entry with a lost extraction response, all three
endings and pinned expeditions after a review. The fixture signs in
disposable local characters only. The long playthrough uses actual map
travel, not injected chapter progress. The mobile project emulates touch
in Chromium, not a physical phone.

The rank fixtures use the server’s level curve, not a grind to that
level. They are reproducible routes, not win-rate estimates. The level
15 and 35 duels use catalog gear and fire starters without a pet or
bloodline. Ritsu keeps a normal player body and gains a new drain move
at the rematch. The level 50 outpost test is a prepared build: matching
equipment tier, Inferno Cataclysm, focused Ninjutsu offense and Taijutsu
defense. Use Clear after Kat activates Magma Frenzy. A less prepared
character can lose this fight; test the return to briefing too.

The Compact has its own art (`shinobij.client/art-source/compact-v1`, painted
2026-12-16). Ritsu, Kuroto, Renji, Virath, Kat and the carter each have a full
visual-novel portrait for their lines and confrontations. Ritsu also has a square avatar (casebook and duel card) and a battle figure.
Each chapter's place has its own scene, and so does the inside of each hideout.
Each hideout map has its own room and corridor floors. Ritsu's world model
(walk and run, eight facings) is published to the art host and pinned as
`src/data/sector-models/ritsu.json`. On the road, Ritsu stands there in that
model's standing pose instead of a round badge.

## What visibly changes after the ending

The Northroad Saddle toll post sits off the painted crossing from Cinder
Foothills. Its duty, standing figure and insignia match the current review
winner: the Oath watch, Iron Seal freight inspection or the Census register.
The display uses existing standing poses, orders, a nameplate and a sealed
file; no new artwork or collectible item ships with it.
Visiting alone does not open a dialog or spend a vote. The display is
read-only, uses the same Monday UTC review, and does not move any NPC.

Ritsu leaves one optional weekly dispatch there. An ally confirms access and
unfastens the service route without consuming an operative’s favor. You
still need to verify who runs the operation and where it is. A truce lets you
enter on the front patrol’s handover: 14 legal moves before it returns;
the inner gate still needs an answer. An enemy sends a false direction.
Comparing it to the on-site register uncovers where the true trail goes.
Without the dispatch, all three endings still have the same ordinary leads
and front entrance. Started operations keep the ruler and route they had
on entry, even if the checkpoint changes while they are still open.
