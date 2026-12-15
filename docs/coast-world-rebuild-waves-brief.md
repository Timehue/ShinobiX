# Codex brief: the coast world after the Reed Relay trial

Written by Claude, 2026-12-06. This is the follow-up to
`docs/art-and-ui/coast-reed-relay-rebuild-brief.md`. **Do not start any of it until the owner
has approved the Reed Relay (113) trial.** After that, the same method, the same
proof at real game size, and the same stop for the owner apply to every wave.

The coast world must serve three things at once:
1. **The current quests.** Every quest stage points at a site id, its approach tile
   and its interior stations. A repainted sector keeps all of them, in the same
   places, working the same way.
2. **The new content** in `docs/coast-of-exiles-plan.md`: the five faction
   hideouts, the five expeditions, the Tide Run, King of the hill and the Warlord
   trials. Each needs a place that exists before the code can use it.
3. **Play.** Walk masks, water and exits stay as they are unless the owner agrees
   to a change. Quest fights, patrols and garrisons depend on them.

## Rules for every wave

- Keep each existing site's id, approach tile, footprint, interior floor and
  stations. Repaint around them. If a site cannot be repainted without moving
  it, stop and say so; do not move it.
- New sites use the ids below (pattern `<region>-<kind>-<sector>`). If the
  suggested approach tile is not a walkable `.` tile beside the place, pick the
  nearest one that is and tell Claude which.
- No signboards and no CSS or SVG shapes over the art. Hill markers and depot
  plates are painted plates.
- Deliver through `output/coast/<region>/` and the admit scripts. Every new site
  needs its shipped painting, or `test:release-assets` fails.
- Report the bytes of each file and each sector's total, old against new.
- Show old beside new at 1366x768 and 390x844, then stop for the owner.
- Local branch only. No push, merge or deploy.

**Owner approved the Reed Relay trial on 2026-12-07** (`codex/reed-relay-trial` at
`13a37a2e5f`, including its site-art allowance of +811,786 B). Build the waves on
top of that branch. Lessons from the trial that now apply to every wave:

- **Walk-behind crops come from data, not from code.** The trial switched them on
  with `sector === 113` in `CoastWorld.tsx`. Before the first wave sector, move
  them into each sector's entry in `shared/coast-art.json` (image, left, top,
  width and feet in fractions of the painting) and have `CoastWorld` read them
  from there. Then no wave adds an `if` for its sector.
- **Only the sectors in the wave change.** Before each stop, diff
  `shared/coast-world.json` against the branch base and list every sector that
  changed. A reordered art list or an unrelated sector in the diff gets reverted.
- **Capture under the same weather.** Pin Clear Skies for both before and after,
  as in the trial's second capture, so the comparison is fair.
- **Props must read at game size.** Nothing that looks like blood, a body or a
  carcass. A clue is an object (a satchel, a sash, a dropped tool).
- **Size allowances need the owner.** Any raise to `scripts/verify-dist.mjs`
  goes in the stop report with the exact bytes per allowance, old and new. It is
  not final until the owner accepts it.

## Wave 2: faction hideouts (plan Phase 2) and the Watch checkpoint (Phase 3)

| Sector | Keep (current quests use these) | New site | Role | Paint |
|---|---|---|---|---|
| 101 Saltstair Slip | `saltstair-dock-101` Boatwright's Slip @123 | `saltstair-hideout-101` **Forge Hall** | Iron Sovereigns hideout, broker Urabe | Building + 1 interior floor (forge, anvils, the broker's counter) |
| 104 Needle Shoal | `saltstair-fish-104` Needle Shoal @128 | `saltstair-hideout-104` **Harbor Barracks** | Broken Banner hideout, broker Iwao | Building + 1 interior floor (bunks, a lowered banner, the broker's table) |
| 109 The Hound Trace | `saltstair-tracks-109` @104, `saltstair-plot-109` Landing Plot @87 | `saltstair-hideout-109` **Beast Sanctuary** | Wild Ascendants hideout, broker Ashigara. 109 is contestable; the sanctuary stays open whoever holds it. | Building + 1 interior floor (pens, feed, the broker's post) |
| 116 Low Water Quay | `brackwater-dock-116` Defector's Quay @63 | `brackwater-hideout-116` **Hidden Archive** | Nameless hideout, broker Ukishi | Stair entrance under the quay + 1 interior floor (shelved rolls, a copying desk) |
| 119 The Folded Cut | `brackwater-tracks-119` Courier's Cache @53 | `brackwater-hideout-119` **Smugglers' Den** | Black Veil hideout, broker Kakeya | Cave mouth + 1 interior floor (crates, a dice table, the broker's nook) |
| 118 Reedwatch Rise | `brackwater-counter-118` Watch Post @63 | `brackwater-checkpoint-118` **Watch checkpoint** | Black Veil freight inspection; The Folded Cut I and III fight here | Toll gate on the road |

Each hideout interior needs stations for: the broker, the shop counter, the
daily job board and the standing record (four stations, named for what is
there, not for the menu).

**Wave 2 approved by the owner on 2026-12-07** (`codex/coast-wave-2` at
`c5a38bab9c`, on top of Wave 0 at `4e4b55237f`). Allowances accepted:
`maxCoastSiteArtBytes` 19,862,316 → 22,344,782 (+2,482,466 B) and
`maxCoastFloorArtBytes` 11,570,118 → 11,597,676 (+27,558 B). Only sectors 101,
104, 109, 116, 118 and 119 changed in `coast-world.json`. One repaint before it
lands: the 118 checkpoint's barrier arm is red-and-white striped like a modern
road boom; it becomes a plain timber pole, nothing else in 118 changes.

The game side is wired by site id: `COAST_HIDEOUT_SITES` in
`shared/coast-factions.ts` maps each faction to its hideout, and a site with
role `Faction hideout` shows "Speak with the broker", which opens
`CoastBroker.tsx` (pledge, goods, specialty goods, that broker's jobs). A test
fails if a painted hideout has no broker or a broker's site loses its role, so
keep the six site ids and roles as they are.

## Wave 3: the other four expedition gates (plan Phase 5)

Each is like Relay Ford: a gate on the sector map and three act floors, played
off the sector map so the quest fights there are untouched.

| Sector | Keep | New site | Act floors (working titles) |
|---|---|---|---|
| 107 Unmoored Garrison | `saltstair-fort-107` @68 (First Footing and Crossing War I fight here) | `saltstair-gate-107` **The Emptied Garrison** (a breach in the wall; opens after Crossing War I) | the breach yard, the barracks row, the keep stair |
| 121 Antlerwash Ford | `briarwood-tracks-121` @64 | `briarwood-gate-121` **Antler Run** (forest trail head) | the trail, the antler shrine, the wash |
| 131 The Horned Rim | `whitecrown-tracks-131` Ibex Scrape @65 | `whitecrown-gate-131` **Horned Rim Climb** (pass gate) | the scree, the ledge path, the rim |
| 147 Keelroot Saddle | `hushcrown-tracks-147` Keelroot Marker @53 | `hushcrown-gate-147` **Keelroot Descent** (shadow trail) | the roots, the hollow, the saddle |

Each act floor needs stations for its fights (two or three), one shrine station
on act II, and the keeper's camp at each checkpoint, as on the Relay Ford floors.

**Claude's review, 2026-12-07** (`codex/coast-wave-3`: `5da92a1aea` the 118 arm,
`35eef002ac` + `6edfda6c52` Wave 3):
- 118: the arm is plain timber now, but the **rest post it lands on is still
  red-and-white striped**. Repaint that post as plain timber too; nothing else in
  118 changes. Both 118 allowances went down, which is fine.
- Wave 3 approved as art: the four gates read at game size, sit on painted ground,
  and only sectors 107, 121, 131 and 147 changed (one new site each, no existing
  site touched). The `requiresQuest` lock for the 107 breach is accepted.
  Allowance: `maxCoastSiteArtBytes` 22,344,580 → 26,243,714 (+3,899,134 B);
  `maxCoastFloorArtBytes` fell to 11,583,202.
- Game side still to wire (Claude): the four gates open `CoastExpedition` once each
  expedition is written in `shared/coast-expeditions.ts`; only Relay Ford exists.

## Wave 4: event and trial sites, each in the phase that uses it

| Sector | Keep | New site | Used by | Paint |
|---|---|---|---|---|
| 117 The Sounding Ledge | `brackwater-fish-117` Sounding Pool @88 | `brackwater-camp-117` **Wreck Camp** | Tide Run (Phase 6): stranded crew and payroll chest | Camp site |
| 111 The Brine Steps | `brackwater-landing-111` Tide-cut Steps @67 | `brackwater-slip-111` **Refit Slip** | Tide Run: boat refit and the crossing | Slipway |
| 110 The High Sill | `saltstair-outcrop-110` @111 | `saltstair-hill-110-a`, `-b`, `-c` | King of the hill (Phase 6) | Three painted hill plates on open ground, well apart |
| any contestable sector | - | one depot plate | Rematch depots (Phase 4) | One plate, placed three times by code |
| 143 Splitvein Ridge | `hushcrown-mine-143` The Silver Seam @65 | `hushcrown-trial-143` **Standard Breach** | Trial: The Shattered Standard (Phase 7) | Trial site + arena floor |
| 141 Bellroot Verge | `hushcrown-shrine-141` The Witness Bell @53 | `hushcrown-trial-141` **Phantom Bell** | Trial: The Nameless Hunt | Trial site + arena floor |
| 145 Pool of the Second Sky | `hushcrown-fish-145` Stillwater Shelf @78 | `hushcrown-trial-145` **Covenant Pool** | Trial: The Black Covenant | Trial site + arena floor |
| 150 The Last Crown | `hushcrown-fort-150` Hushcrown Garrison @77 | `hushcrown-throne-150` **Throne of Exiles** | Final fight against the Warlord's Champion | Throne room floor |

**Claude's review, 2026-12-07** (`codex/coast-wave-4` at `8b89efcda7`): only
sectors 110, 111, 117, 141, 143, 145 and 150 changed, each gaining its new sites
and no existing site moved. Approved as art: the Refit Slip, Wreck Camp, three
trial arenas, Throne of Exiles and the rematch depot plate
(`shared/coast-rematch-depots.ts`, six contestable sectors). **One repaint before
it lands:** the three 110 hill markers do not read at 1366x768 (Splitstone Crest is
smaller than the player figure and blends into the rock); they become larger
painted mounds about two to three tiles across, with the same ids and approaches.
Allowance: `maxCoastSiteArtBytes` 26,243,714 → 29,122,162 (+2,878,448 B),
`maxCoastFloorArtBytes` 11,583,202 → 11,636,142 (+52,940 B), to be re-measured
after the hill repaint. **Both repaints approved by Claude, 2026-12-07:**
`dbcdcd90a9` (the 118 rest post is plain timber) and `3004369579` (the three 110
hills now read as stone mounds at game size). Final Wave 4 allowances:
`maxCoastSiteArtBytes` 26,243,714 → 29,132,934 (+2,889,220 B) and
`maxCoastFloorArtBytes` 11,583,202 → 11,634,026 (+50,824 B). Wave 5 (Saltstair) runs
on `codex/coast-wave-5-saltstair` at the owner's word. Game side still to wire (Claude): the server never sends
`rematchSector` yet, and the Tide Run, King of the hill and Warlord trials are
not built.

## Wave 5: the rest of the coast, one region at a time

Saltstair (101-110), Brackwater (111-120), Briarwood (121-130), Whitecrown
(131-140), Hushcrown (141-150). The same rules: keep every site, repaint the
sector whole, show old beside new, stop after each region.

## New quests may add places

When Claude writes a quest that needs a place that does not exist, Claude adds
it to section 4a of the plan and sends it to you with an id, sector, approach,
footprint and what it is for. Nothing is painted from a guess.
