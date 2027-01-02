# Pet Showdown — the flagship pet battle mode

## Current runtime

Pet Arena and the ranked Pet Colosseum use the real carried squads and
simultaneous commands described in [Pet Arena](design/pet-tactics-prototype.md#live-arena).
New ranked and sparring rooms seal two active companions and two reserves
per side. The server applies Arena stat and power tuning once and excludes
gear and item bonuses. Existing rooms keep their sealed values.

Beastfront remains AI-driven. Native NPC, story, wild and Dungeon battles
share the cinematic renderer and squad, move and target console. Direct
challenges enter the command room. The continuous-time duel and Fight Plan
screen are retired. Gauntlet retains its board authority. Dungeon Rare Beast
uses a server command session bound to its parent run.

Fresh NPC fights seal `response-v2`: Guard/protection precede attacks, damage
compression remains active at every level, and unprepared/prepared signatures
approach 60%/75% maximum HP before defense. Paid NPC difficulty uses matched
rarity with different training, policy, traits and gear. Existing sessions,
historical descriptors and input-only territorial/retained ranked proofs keep
their sealed legacy rules. The numeric source remains the server engine;
[the October 11 audit](audits/pet-battle-unification/README.md) records
the NPC rules and limitations. The [roster check](design/pet-tactics-prototype.md#reproduce-a-roster-check)
exercises the live ranked and sparring path.

## Historical launch design

The sections below describe the August launch and subsequent historical design
notes. They are not the current ruleset; use the runtime owners and dated audit
above where those earlier mechanics differ.

*Shipped 2026-08. Replaces the continuous-sim Pet Coliseum as the player-facing
flagship; the legacy engines remain live only for their cross-system consumers
(Hollow Gate seals, clan war, sector war, pet ladder, gauntlet) pending a
separate migration/retirement pass.*

## Why the old modes failed

Two prior architectures (a 30 Hz auto-sim with player "nudges", and a tactical
grid arena) both fought the same losing battle: **continuous-time simulation
destroys readability and agency at once.** The engines' own comments document
stall-breakers, forced-engage timers, and "both pets standing there staring"
freezes. With a handful of animation clips per GLB, real-time creature motion
reads as mush; with outcomes smeared across 30 ticks/second, the player can
never attribute a result to a decision.

## The design

A **turn-based command battle** with **classic monster-battler presentation**:
one action at a time, each sold by a camera cut, a windup→strike→recover clip,
projectile/impact VFX, a damage number, and an effectiveness banner. Formats
1v1 / 2v2 (flagship) / 3v3 — same engine, different slot counts, all pets
active (no bench in v1).

Core mechanics:

- **Four-move kits from real pet data.** A pet's existing `jutsus` (23 kinds:
  burn/stun/taunt/mark/…) become its moves, plus a universal cheap
  `Swift Strike`. The kit's `signature` jutsu is reserved as the super.
- **Per-pet stamina (reference-style push-your-luck).** Moves cost 30/45/60 by
  power band; +25 regen per round; `Rest` (stamina only, no heal) and `Guard` (halve
  damage, +meter) are always-legal actions. **Overexertion is allowed**: cast
  without the stamina and the move still fires, but the pet is *winded* and
  skips its next action.
- **Super meter.** Fills from dealing (+10), taking (+18) and guarding (+14)
  hits — the losing side charges faster, which is the comeback valve. At 100 it
  unlocks the signature move at ×1.6 power with a cinematic camera takeover.
- **Element wheel** (existing chart: Fire>Wind>Lightning>Earth>Water>Fire) at
  ×1.3 / ×0.8, always announced ("Super effective!").

- **No round limit, no draws.** A fight ends when a team falls. If it runs long,
  **attrition** sets in from round 14: every pet bleeds a ramping share of its
  own max HP and healing decays to nothing, so the fight closes itself without
  the game ever picking the winner (round 18).
- **Statuses** map all 23 jutsu kinds onto turn-based effects (stun/freeze skip
  turns, taunt redirects in 2v2+, mark amplifies the next hit, shields soak,
  burn/wound tick at round end, etc.).

Opponents (v1) are AI teams sampled from the live `PET_CATALOG` in three tiers
— Scrapper / Warrior / Champion — scaled to the challenger's own pet levels,
with tier-graded AI (focus fire, element targeting, super discipline, deliberate
overexertion to close kills at Champion).

## Architecture — server-only engine

```
client                              server
  start(format, tier, petIds) ───▶  seal pets from save (+ceilings), build AI
                                    team, mint KV session (45 min TTL)
  ◀─ public state view
  turn(commands[]) ─────────────▶   sanitize commands, pick AI commands,
                                    resolveShowdownRound() → events
  ◀─ turn script (events) + state   client plays the script cinematically
  … final turn ────────────────▶    settle win under save lock (receipt),
  ◀─ events + reward + character    delete session
```

- **The engine exists only in `api/_pet-showdown/engine.ts`.** No client
  mirror, no parity generator, no lockstep, no input-log replay. The client
  (`components/PetShowdownBattle.tsx`) is pure presentation and renders event
  numbers verbatim.
- Deterministic: integer mulberry32 rng carried in the session; no
  `Math.random`/`Date` in combat.
- **Reward integrity** follows the house pattern: magnitude sealed at start
  (`sealedOpponentLevel` from the generated AI team), outcome server-computed,
  payout idempotent via a `sd:<sessionId>` receipt in
  `redeemedPetBattleTokens`, same ryo formula (`max(20, level*2)`) and the same
  shared 100/day `dailyPetWins` cap as the legacy coliseum — an economy-neutral
  swap of faucets. Ryo is client-owned: the client adopts the returned
  character snapshot.
- Kill switch: `DISABLE_PET_SHOWDOWN=1` (ships ON). Client headline flag:
  `petShowdown.v1` (default ON; `"0"` restores the legacy Coliseum as lead).

## Client presentation

- Reuses the proven 3D layer untouched: `PetModel3D` (8-clip authored rigs —
  windup/strike/recover map onto the single `attack` clip's three windows),
  `PetModelBoundary` per fighter, `petCombatModel` gate with a full-body card-
  art billboard fallback, `projectileVisual` spec, coliseum floor/backdrop.
- `PetShowdownBattle` plays the turn script beat-by-beat: camera director
  (wide → duel-axis framing → super swoop), melee lunges, ranged projectiles,
  hit flash + stagger, screen shake, damage popups, banners, KO slow-fade,
  victory pose.
- Fullscreen overlay follows the house contract: portal to `document.body`,
  `.pet-combat-takeover`, `.pet-combat-active` scroll lock, and the two
  SEPARATE lifted signals (fullscreen vs unresolved-battle) via the same
  `setPetBattleActive` / `setPetFullscreenActive` App state as PetArena.
- Entry: `petShowdown` screen (App.tsx lazy import + render branch), headline
  CTA on PetArena's Coliseum tab.

## Files

Server: `api/_pet-showdown/engine.ts`, `api/_pet-showdown/ai.ts`,
`api/pet/showdown.ts` (+ `server.ts` route), tests in
`api/_pet-showdown/engine.test.ts`. Shared contract:
`shared/pet-showdown-contract.ts`. Client:
`shinobij.client/src/screens/PetShowdown.tsx` (+ `.css`),
`components/PetShowdownBattle.tsx`, `lib/pet-showdown-api.ts`, flag in
`lib/pet-coliseum-flag.ts`; guards in `lib/screen-guards.ts` +
`lib/notifications-core.ts`.

## Balance model (tuned 2026-08-07)

`scripts/showdown-balance.mjs` pits every wild-spawnable catalog species against
every same-rarity species through the real engine (both sides AI-driven,
seeded, deterministic). The raw catalog produced a broken meta — trackers 72%,
Fire 23%, 12-round judge-heavy attrition — because the catalog statlines were
priced for the continuous sims' behavior levers (kiting ranges, positioning)
that turn-based play removes. Four engine-side mechanisms fix it without
touching the shared pet data:

1. `DAMAGE_SCALE = 2.35` — KO pace lands at ~8.5 rounds, judge ~14%.
2. **Species budget normalization** — each pet's combat stats scale by
   `(rarityMedianBudget / speciesTemplateBudget)^0.6`, computed from the
   CATALOG TEMPLATE so player training gains keep full value. Compresses the
   ~65% same-rarity budget spread while preserving fast/tanky personality.
3. **Role identity pricing** (`ROLE_DAMAGE_MULT` + assassin execute below 40%
   hp + sage heal bonus) — restores the price the old sims charged for the
   tracker statline and the burst assassins lost.
4. **Element identity pricing** (`ELEMENT_DAMAGE_MULT`/`ELEMENT_TAKEN_MULT`,
   wheel softened to 1.16/0.9) — normalizes the Earth/Lightning statline edge;
   the wheel decides ~73% of advantaged matchups (an edge, not a hard counter).

Result: every role and element inside 40–60% overall; `scripts/
showdown-balance.test.ts` ratchets the sweep in CI (35–65 role/element bands,
pace 5.5–11.5). ~25 of 140 species sat outside 25–75% at this tuning, from kit
composition differences — kit-level (kind-value) tuning is the remaining lever.

**This section is the 2026-08-07 snapshot and the tables have moved since.**
Round 18 deleted the round cap and the judge, round 19 re-fitted the role and
element tables from measurement after Rest stopped healing, and round 21 raised
budget damping to 0.78, extended the CI slice to all four rarities and added the
per-species band. The current measured spread is in Follow-ups.

## Round 3 — the reference model depth + painted VFX (2026-08-07)

System: signatures now SPLASH every other living foe at 0.72x in team formats;
**ally element synergy** (+10% with a "Synergy!" callout when a living
teammate's element beats the target — team-building matters); a projected
**turn-order strip** (`nextOrder` in the state view, haste/slow applied, rng
tiebreaks excluded); ▲/▼ **matchup hints** on targeting cards.

VFX (`components/PetShowdownVfx.tsx`): the bundled hand-painted FX flipbooks
(`assets/fx/<key>/NNN.png` via lib/jutsu-fx-assets — the same CC0 sets the DOM
renderer used) now play as additive billboards in the 3D scene — per-element
impact detonations, heal/buff/shield bursts, cast-charge gathers; painted
projectile heads (`assets/fx/projectiles/*.webp`) with spin/wobble/flicker from
the projectileVisual spec plus a fading trail; melee afterimage streaks;
signature light pillar + ground shockwave + full-screen flash; and looping
**status auras** (burning pets visibly burn, frozen pets frost, buffed pets
glow). All presentation-only; every number still arrives in a server event.

## Round 4 — the bench, the switch, and the AAA shell (2026-08-07)

**Bench + switching** (the prediction layer that replaces board movement —
grounded in a competitive-design research pass over the classic monster battler and the reference model):
every format now picks up to 3 pets (field size 1/2/3 + reserves). `switch` is
a command that resolves BEFORE all attacks (the classic monster battler priority) — the incoming
pet eats anything aimed at the slot, and both pets forfeit the action (the
minimum friction floor so switch-spam isn't free). Benched pets regen stamina
and tick cooldowns but their statuses are FROZEN (you can't wait out a burn) —
The reference model "switching as stamina rotation" identity. KO'd field pets are
auto-replaced from the bench at round end (reinforcements); a side loses only
when the whole TEAM falls; the judge scores team-wide HP%. Warrior/champion AI
makes matchup-driven switches. On screen, pets physically gallop between the
bench row and the front line (lineup state + a live position map; fighters walk
to their assigned slot, the fallen stay where they dropped).

**Research-driven tuning**: damage roll widened to the genre-proven ±8% in 16
discrete steps; species-budget weights corrected for the formula's true
marginal values (atk ≈ 3x def under atk²/(atk+def) — glass cannons no longer
get a normalization subsidy); damage-scaled **hit-stop** (110ms + 0.45ms/dmg,
cap 330ms, ×1.4 for Lightning) freezes skeletal animation at contact via the
PetModelFrame timeline clock. Bands re-verified: roles 43-57%, elements 40-60%,
pace 8.6 rounds, judge ~15%.

**AAA shell**: five painted arenas (coliseum/grove/frost/storm/volcano) picked
per session with stage-tinted lighting + drifting motes; Bloom post-processing
(petBloom flag); VS intro card; portraits on every HUD card; bench cards with
BENCH badges; the Switch action with a bench-pick flow.

## Round 5 — the wheel sharpened, per-element move identity, seen-and-fixed UI (2026-08-08)

**Element wheel 1.16/0.9 → 1.5/0.75** (swing 2.0), grounded in a dedicated
research pass (a proven 1.5/0.66 flat pet-battle chart in a switch-centric
format; the genre's fan-consensus ±25% standard; licensed games in the genre
either skip the
wheel or use ~±25%; the classic monster battler/the reference model's 2x/0.5x only works with dual-type
ambiguity/doubles damping). The switch-economics math: at 1.5/0.75 a
half-flip switch pays back in ~2.7 rounds, a full flip in ~1.3 — switching is
now the central decision the bench was built for. Cycle symmetry keeps
aggregates intact: post-change sim bands are the TIGHTEST yet (roles 45-55%,
elements 43.5-55.1%, pace 8.2 rounds, judge 11%). The 93% advantaged-matchup
rate in the benchless 1v1 sim is intended — live play answers it by switching.
Canon note: the friendlier 0.75 floor (not 0.66) reflects the source
genre's "power can overcome nature" rule. Reserve option if telemetry shows switching
underused: 1.5/0.66. Wu-Xing "generating cycle" ally-synergy noted as a
future team-mode layer.

**Per-element move identity** (`ELEMENT_TRAVEL` in PetShowdownVfx): Fire = a
straight searing fastball; Water = a low skimming wave; Wind = a FAN of three
crescents that opens mid-flight and converges on the target; Earth = a high
lobbed tumbling boulder; Lightning = NO travel — a tall bolt strikes from the
sky at the impact moment. Signatures additionally detonate their element's
painted flipbook large over the kaboom.

**Seen-and-fixed UI** (first real screenshots via headless Playwright): bench
row moved from the camera foreground to side WINGS (player left, enemy right);
pet cards widened to full names with a two-row layout and a proper BENCH pill;
turn-order chips now show portraits; move buttons carry the commander's
element as a colored edge.

## Round 6 — support VFX complete, kit-power normalization, kind-value tuning (2026-08-08)

**Every buff/debuff/heal family now has its own painted burst AND a lingering
aura on the afflicted pet**: debuff → shadow wisps, slow/movelock/confuse →
vortex, mark/stun → crackling sparks, taunt → power flare, lifesteal → blood
burst; debuffed/slowed/marked/confused/stunned pets carry looping auras just
like burning/frozen ones. Stun/freeze turn-skips flash their effect on the
skipping pet. Synthesized signatures now scale with rarity (72% of the tier's
power cap) instead of a flat 260.

**Kit-power normalization** (the stat budget's sibling): same-rarity kits vary
wildly in authored move power — three mythic assassins carried 92-100-power
kits in a 450-cap bracket and sat at 5-11% win rate. Each pet's move powers
now scale toward its OWN rarity's median kit power (damped ^0.6, clamped
0.8-1.35; deliberately NOT cross-tier blended — that neutralized the fix).
Kind-value tuning from the new per-kind carrier analysis: DoT initial 0.82 +
24%/tick, push/pull 0.85 + 16 stamina drain, shields softened to 0.9x pool.

**Results**: species outliers 25 → 10; elements 45.9-53.9%; roles 44-56%;
pace 8.1 rounds; judge 10.3%. Cross-rarity ladder measured: rare>standard
92.5% (the catalog's steepest cliff — accepted as PROGRESSION, and AI tier
pools are now single-rarity so it never decides fairness inside one fight),
legendary>rare 62.5%, mythic>legendary 75%. Known per-species outliers
needing kit re-authoring in the shared catalog (not engine distortion):
Abyssal Oni Hound, Stormgod Raijin (mythic assassins with under-powered
authored kits).

## Round 7 — the reference model technique engine, kit surgery, cut-camera grammar (2026-08-10)

**reference-style technique mechanics** (the two we lacked):
- **Per-move PRIORITY, multiplicative** (order = pet speed × chosen move's
  priority — the reference model's model, gentler than the classic monster battler's absolute brackets): Guard
  1.5x, quick jabs (≤80 power) 1.15x, normal 1.0, haymakers (>220) 0.8x,
  signatures 0.75x, Rest 0.9x. The round's order is now a CONSEQUENCE of the
  commands — a guard raises before the fast attacker lands; the nuke swings
  last. Deck buttons show ▲/▼ pace arrows.
- **HOLD**: haymakers are unusable until round 2 in battle, signatures until
  round 3 (readiness ticks everywhere, field or bench — the reference rule).
  Kills the alpha-strike opener; deck shows "Charging — round N".

**Kit surgery** (owner-authorized moveset changes, done as SHOWDOWN-SIDE
overrides so the shared catalog and the legacy modes are untouched):
`SHOWDOWN_KIT_OVERRIDES` re-authors the three mythic assassins that shipped
standard-power kits (Worldstorm Dragon, Abyssal Oni Hound, Stormgod Raijin) —
proper mythic burst kits with mark setups and lifesteal sustain. Overridden
kits skip kit-power normalization (they're authored at correct tier power).
Result: worst species now 21.4% (was 5.6%); elements 46.7-53.3%.

**the classic monster battler cut-camera grammar**: non-super actions now CUT instead of
lerp — a low behind-the-shoulder shot frames the windup, then a HARD CUT to a
side-on shot of the victim for the strike; supers keep their continuous
letterboxed swoop. Every action opens with the classic declaration banner
("Red Fox used Flame Bolt!").

## Round 8 — the full the reference model stamina economy (2026-08-10)

The stamina system was half-the reference model (overexertion, Rest, bench regen existed);
this round completes the model with the three missing pieces:

- **The pool is a STAT**: max stamina derives from bulk at seal time
  (`55 + maxHp/16 + defense/6`, clamped 80-125) — a war tortoise casts
  longer than a glass kitsune. HUD stamina bars are now fractions of the
  pet's own pool.
- **Low regen** (the reference model: 5%+1; ours: 7%+2 per round, field or bench):
  passive income sits far below nuke cost, so "spam your best move" is
  arithmetically self-terminating within a few uses and Rest (~22%+2) is a
  real rotation beat. Costs rebalanced for the tighter economy: basic 14,
  light 18, medium 32, heavy 52.
- **Overdraft draws blood**: using a move beyond remaining stamina still
  fires it, but the pet pays 2 HP per point of deficit (it CAN self-KO) on
  top of being winded next round — the reference overexertion chip, shown as a
  damage popup on the actor.

Bands re-verified unchanged (pace 8.2, judge 11.1%, elements 46.9-53.1%,
roles 45-56%); 33 showdown tests green.

## Round 9 — traits, equipment, and pure stamina+hold gating (2026-08-10)

**Traits fight now** (stat bonuses were already baked into stored stats; these
are the live-combat identities on top): Aggressive +6% damage, Loyal +20%
meter gain, Guardian blocks at 42% instead of 50%, Swift +8% effective speed,
Lucky shifts the damage roll window up 3%, Battleborn enters with 25 meter;
ultras — Fateweaver +8% damage/+10% meter, Hollowborn drinks 8% of damage
dealt, Boonbringer doubles its ally-synergy bonus.

**Equipment fights now**: equipped PvP gear applies its stat mods to the live
stats before sealing (an earned bonus the species normalization deliberately
does not wash out) and all five combat procs run in the engine — Aegis start
shields, Venomfang on-hit poison, Executioner's execute bonus, Final Bastion
last-stand reduction, Bloodthirster lifesteal. The gear name rides the view
for the HUD.

**Cooldowns are GONE** — stamina and hold are the only gates, exactly the
The reference stamina model. The removal surfaced two degenerate metas the sim caught and
the round fixed:
- Control spam (stun/freeze chains → 45% judge decisions): control kinds now
  cost like haymakers (44+), carry Hold 1, and a pet that pays a stolen turn
  gains 2 rounds of *steadfast* (control immunity) — the engine's Sleep
  Clause.
- Heal spam (18-stamina heals every round = unbreakable sustain): heals cost
  40+ and carry Hold 1.
Plus two throughput fixes: DAMAGE_SCALE 2.35 → 3.3 (the reference model pairs low regen
with hard-hitting techniques) and the AI no longer rests while a jab is still
affordable. Role multipliers retuned for the no-cooldown meta (defender 1.22,
tracker 0.84). Final bands: roles 42.4-54.1%, elements 42.2-56.9%, pace 8.7
rounds, judge 24%, species outliers 8 (best yet). 35 tests green.

## Round 10 — training made meaningful, ratio formula, logic audit (2026-08-10)

**The damage formula changed shape**: atk²/(atk+def) → the classic monster battler's pure-ratio
`DAMAGE_SCALE × (power/100) × REF_DEF × atk/def`. Under the old shape an
attack point carried ~3x a defense point's value, making defense TRAINING a
trap buy. Under the ratio shape attack, defense, and hp all carry equal
marginal weight. The new TRAINING RELEVANCE analysis (a pet trained +60% in
one stat vs its untrained twin) proves every focus is now a real choice:
attack 86.7%, hp 86.7%, speed 80%, defense 73.3% (defense was ~55% before).

**The ratio formula's known cost, handled**: it cancels uniform stat
inflation, which ERASED the rarity ladder (mythic lost to legendary 32.5%).
Cross-tier superiority is now granted deliberately via
`RARITY_DAMAGE_TIER` (1 / 1.04 / 1.1 / 1.26, attacker-over-defender ratio so
same-tier fights are untouched) — ladder restored: rare>standard 82.5%,
legendary>rare 70%, mythic>legendary 62.5% (measured with same-element pairs;
the old sampler let the 1.5x wheel swamp the tier gap). Budget weights
repriced for the new elasticities (def 1.3); cross-tier blend eased to 0.3.

**Logic audit fixes**: overdraft self-chips no longer FARM the super meter
(applyDamage grantMeter flag); a winded pet can no longer dodge its stolen
turn by switching to the bench.

Final bands: roles 43.3-53.6%, elements 44.6-55.0%, pace 7.0 rounds, judge
11.3%. Species outliers 18 but shallow (worst ~20% — historically 2-6%);
the added spread is the price of element identity under the stronger wheel.
35 tests green.

## Round 11 — the AAA pass (2026-08-10)

Driven by a 46-agent audit across balance, UI, VFX, engine logic and AAA-gap
research; 25 of 40 findings survived adversarial verification and were built.

**Correctness / exploits**
- **Prototype-key crash + NaN pet.** A pet id/role/trait of `constructor` or
  `__proto__` resolved to an inherited `Object.prototype` member on a bare
  table read — non-nullish and non-numeric — which 500'd the start endpoint
  and, worse, propagated NaN into hp so `hp <= 0` was never true: an
  unkillable pet on a reward path. All identity fields are now allowlisted and
  every tuning-table read goes through an own-property numeric lookup, with
  NaN backstops on damage/heal.
- **Super-priority exploit.** Commands were sanitized twice — once for the
  turn-order sort, once at action time against mutated state. A super
  submitted at meter 82-99 sanitized to `guard` for the sort (buying the 1.5x
  guard slot), topped its meter up from damage taken, then fired early ahead
  of every enemy Guard. Now sanitized exactly once and carried forward.
- **87 of 140 species had lost their authored signature name.** `_catalog.ts`
  authors the signature last, and a `slice(0, 5)` ran before the signature
  lookup — so "Lunar Eclipse: Ninetail Requiem" displayed as "Fire Overdrive".
  Fixed with a power FLOOR (never a nerf, never a buff), so every sealed
  number is byte-identical and only the name changes.

**Balance** — the AI was the biggest lever. Its "already applied" penalty
checked `target.statuses` for the raw kind, but self-buffs land on the ACTOR
under renamed keys (barrier→shield, move→haste, dot→burn, movelock→slow), so
the penalty never fired and **barrier was 24.8% of all AI commands — more than
plain damage**. `storedStatusKind` is now the single source of truth both the
engine and the AI read. The AI also rotates its bench on the half-flip and on
stamina, not only a full element flip (which held in ~2% of rounds).
Result, with the element identity tables retuned for the corrected AI:

| | before | after |
|---|---|---|
| roles | 43.3-53.6% | **48.4-52.7%** |
| elements | 44.6-55.0% | **49.2-52.0%** |
| judge decisions | 11.3% | **0.9%** |
| species outliers | 17 | **7-13** |
| training relevance | def 73.3% | **def 86.7%** (hp 83, atk 80, spd 73) |

**Round cap now scales with bench depth.** A flat 14 could not resolve a team
fed in one at a time: 1v1 with two reserves ended **87.2%** of its games on the
timer. The cap extends per reserve, leaving 2v2/3v3 (which field everyone at
once) exactly as tuned.

**UI / readability**
- Move buttons carry a server-authored **effect line** — a 168-power stun
  landing 84 damage was previously indistinguishable from a 168-power hit.
- The element matchup readout no longer requires multi-target mode, so it
  finally renders in **1v1** — the format whose blurb sells the wheel. Now a
  filled pill reading `▲ STRONG ×1.5`, not a colour-only arrow.
- Status pips show **remaining rounds** and a plain-English tooltip
  (shields include their remaining pool).
- A pet that will lose its next action is **no longer asked for a command**
  (it used to get the full deck and a timing needle for input the engine
  discards). A stunned pet still gets its switch decision.
- Overdraft is pre-warned with the exact HP cost before you commit.
- The **judge** is announced and explained on the result panel — it decided
  fights the player was never told about.
- Trait and gear are shown on the roster picker (where team-building happens)
  and on the player's battle cards.
- A closed-by-default **rules panel** in the lobby, and the in-game guide's
  wheel numbers were wrong for this mode (it taught the Coliseum's ±25%).

**Feel / accessibility**
- Impact recoil is now **damage-scaled** (`impactPower` was never assigned, so
  every hit used the same restrained flinch).
- The victory pose latches off the end EVENT, not the finished phase — the
  winner used to stand in a plain idle through the entire victory beat.
- Full **`prefers-reduced-motion`** support (the mode was the only one in the
  codebase without it): shake, flash, bloom and overshoot animations drop,
  information-bearing HP transitions and the camera's hard cuts stay.
- The **timing needle is keyboard-reachable** — it bound `pointerdown` only,
  so keyboard players were permanently capped at the base multiplier.
- An **audio toggle** inside the takeover, which hides the global one.
- Mobile portrait gutter regression fixed (a `padding` shorthand inside the
  mobile block was resetting it, overlapping the portrait onto the stat line).

**Deferred, deliberately** — camera shot variety, the draft-aware turn-order
strip, combat-reactive stage light, the post-battle stat recap, and gear-proc
attribution in the battle log. All are additive polish with no correctness or
balance impact; each is scoped in the audit work order.

## Round 12 — the deferred polish (2026-08-10)

The five items round 11 scoped and deliberately postponed, all built.

**Camera shot variety.** Non-super actions now pick from three windup and
three strike framings, seeded off the **queue index** (not a wall clock, which
would pick different shots on replay). Ranged attacks get an off-axis "slot
line" framing that holds both bodies so the throw travels across frame; melee
keeps the behind-the-shoulder traverse. A lethal or heavy blow pushes the lens
in (side 4.8→3.2, height 2.3→1.7). Switches get their own shot tracking the
arriving pet, and the battle ends on a slow **orbit of the survivor** that
keeps turning behind the result panel. All framings are clamped inside the
arena shell, and the portrait pull-back now travels along the look vector
instead of scaling the position (which used to send low shots into the floor
and high ones through the backdrop).

**Draft-aware turn-order strip.** The strip recomputes from the live draft,
mirroring the engine's `speed × chosen-move priority` — so picking Guard or a
signature visibly re-sorts your chip. A drafted **switch removes the pet from
the round entirely** (and does not insert the incoming pet, which spends its
action arriving) — the largest single order change a command can make.
Skipped pets keep their slot, dimmed and struck through. Enemy chips carry a
`?` and stay at neutral priority, and the strip is honestly relabelled
"Est. order" rather than presenting a guess as truth.

**Combat-reactive stage light.** The arena now flinches with the hit: ambient
and the ember point-light punch off the *camera's own shake envelope*, so
light and shake can never drift apart, and the ember tints to the attacking
element for the duration. The key and hemisphere lights are deliberately left
alone — they carry each painted arena's identity.

**Post-battle recap.** Per-pet damage, KOs and supers, best first, with an MVP
crown and the daily-win counter that was already on the wire with zero
consumers. Tallied at **ingest**, not during playback, so fast-forwarding or
leaving early cannot change the numbers.

**Gear/trait proc attribution.** Named effects (`procs[]` on the target
payload) now ride each hit: Execute, Mark, Executioner's Talon, Final Bastion,
Bloodthirster, Hollowborn, Guardian and the damage traits. They used to bend
damage with nothing on screen to attribute it to. Verified balance-neutral —
the sim is byte-identical, because attribution only observes.

## Round 13 — the JRPG command HUD, and targeting by creature (2026-08-10)

Reference-led pass on the battle UI: the console-RPG layout (ornate status
plates in the corners, a vertical command menu, a move inspector) plus the one
interaction change that carries it — **you target by clicking the creature, not
its name card**.

**Click the model.** Every fighter carries an invisible 2.1 × 2.4 × 2.1 hit
volume (sized generously for a thumb, not for the mesh) that is interactive
**only while that pet is a legal pick**, so it can never steal a stray click
during playback. A legal target floats a spinning triangular reticle above it
and lights its own plate on hover; the inspector gains a `→ target` line naming
what the pointer is over. One `pickTarget` entry point now serves all three
picks — enemy for an attack, ally for a heal, reserve for a switch. The plates
stay clickable as a **keyboard/assistive fallback** (a `<button>` only when it
is a legal target), because a 3D hit volume is not reachable by Tab. Reserves
wait in the side wings and can sit outside the standoff shot, so the switch
prompt names the plate as the reliable target rather than pretending otherwise.

**Status plates.** The old stacked cards became gold-rimmed lacquer plaques:
portrait with an element-tinted rim, name / Lv / element mark, then HP and
Stamina each as key + track + **`cur / max` numerals** — the readout the cards
never had — with the slow-draining red chip layer preserved under the HP fill.
The signature meter is a hairline under both bars. Bench plates drop the
element mark and the meter to buy name room, because a reserve you are
choosing between needs its NAME legible above all else.

**Command menu.** A vertical console list — Attack / Skill / Guard / Rest /
Switch — with a ▶ selection arrow, per-row EN costs, and arrow-key navigation
alongside the mouse. **Skill** opens the technique sub-list (kit moves, then
the signature, then Back). Only an unmet **Hold** disables a row; a move you
cannot afford stays selectable, because overdraft is a legal, priced choice and
the inspector says exactly what it costs. Rows are built by a pure builder that
returns **declarative actions** rather than closures — the component dispatches
them — which is what keeps the row data clear of the command handlers (those
reach refs, and the React compiler forbids touching refs during render).

**Move inspector.** Bottom-right: move name in its element tint, an
element · kind tag, the server-authored effect line, and PWR / STA / PACE /
HOLD chips, over an oversized element glyph bled into the corner. Warnings are
computed from the same server-sent fields — overdraft cost in HP, an unmet
hold, an unfilled meter.

**Mobile.** The plate rows stack no more: each team gets one horizontally
scrolling row, so HUD height is fixed regardless of team size (the wrapping
grid ate the whole screen and left no arena visible). Menu and inspector stay
side by side rather than stacking, which used to push the readout off the
bottom edge; the turn-order strip drops clear of the top bar. Verified at
1440×860 and 390×844.

Balance untouched — this round adds no number to the engine and reads none it
was not already sent.

**What the review pass caught.** Nine defects survived adversarial verification
across six lenses, all fixed before commit:

- **Guard's inspector line was affirmatively false.** It claimed guarding makes
  the signature meter "fill faster"; the engine pays a guarded pet
  `SHOWDOWN_METER_ON_GUARDED_HIT` (14), *less* than the 18 for eating the hit —
  guard is only ahead per point of health. Both figures now come from the
  contract, so the sentence cannot drift from the table again, and Guard's
  otherwise-empty PWR chip became a METER chip.
- **The switch line only held in 1v1.** The engine has no slot inheritance: an
  attack aimed at a pet that leaves the field falls through to the first pet
  still standing (or the taunt holder), which in 2v2/3v3 is usually *not* the
  arriving pet. The copy now branches on the field count.
- **Menu rows were natively `disabled`**, which fires no hover and takes no
  focus — so the inspector line explaining *why* a row was unavailable ("Still
  charging — unleashes from round 3") was unreachable by any input. Rows are
  `aria-disabled` now, with activation guarded in the handler.
- **Keyboard focus fell to `<body>` on every menu transition.** The battle is
  portalled to the end of `document.body`, so recovering it meant tabbing
  through the entire background app. Both panels now reclaim focus on mount —
  and only when it was genuinely orphaned, so a mouse player never gets yanked.
- **A hover could latch forever.** r3f deletes a mesh's handlers the moment
  `targetable` goes false and drops the hovered entry before its own eventCount
  guard, so a pet that stopped being a legal target under a stationary pointer
  never fired pointerout. The hover is derived from the targeting state now
  rather than trusted to expire.
- Plus four CSS defects: a reduced-motion `animation: none` that lost on
  specificity (so the one continuous animation the block exists to kill kept
  running), inspector stat values overflowing their pills on a phone, a stale
  `margin-left: auto` right-aligning a whole tag row, and phone-width plate
  names truncated to a few letters.

Two claims were investigated and **rejected as non-defects** worth recording:
the `moveIndex` the server reads addresses the engine's own move list, which
the view mirrors with the signature appended last — so both the old filtered
index and the new real index resolve identically; and the overdraft HP literal
predates this round.

## Round 14 — the art pass (2026-08-11)

Research-led: older console monster battlers for the material logic, a current monster battler
for the geometry, the reference model for the two-bar readout, then one spec applied across
the mode.

**The direction.** The HUD is lacquered shrine hardware bolted over a live
arena. A dark translucent body so the arena reads straight through it, an
**opaque** brass rim doing all of the contrast work, and state expressed by
recolouring the chrome rather than by adding badges. Every framed surface —
plate, menu, inspector — carries the *same* eight-hairline corner bracket, and
state changes only its ink and opacity, never its geometry. **Every
`backdrop-filter` was deleted**: in-battle overlays must not blur the arena,
and a blur pass per panel over a live r3f canvas was the most expensive line in
the stylesheet on a phone.

**The icon set.** 42 authored glyphs in `components/icons/ShowdownIcon.tsx`
replace every OS emoji in the mode — element crests, move kinds, statuses, menu
actions, HUD chrome. Emoji were never ours to control: the same codepoint ships
as saturated bitmap art on one platform and flat outlined vector on another, so
the mode's entire symbol language changed shape, palette and light direction
per operating system. These share one shape language: 24×24 with a 20×20 live
area, filled silhouettes in `currentColor`, detail cut with evenodd rather than
drawn in a second colour, light from the top-left, and a 14px legibility floor
that several first drafts failed and were redrawn to meet. It is deliberately
**not** an extension of `GameIcon`: that module rides the entry chunk, and
Showdown is lazy, so a separate module costs the startup graph nothing.

Two densities, two media: the vector crest below 28px, the existing painted
WebP only at 92px in the inspector watermark — painted art turns to mud at plate
scale, and only the vector tints. Per-move painted art was considered and
rejected: 140+ moves × 5 KB for a surface 24px tall is the entire build budget.

**Hardware, not boxes.** Bars became channels cut into the lacquer — a slate
slab, radius on the leading corner only, a 26° cut on the trailing end, and a
*vertical* gloss ramp so a bar never changes character as it drains (only the
hue moves at 50% and 20%). The two-letter `HP`/`EN` text keys became 13px marks
tinted to their own bar, which bought the name the horizontal room it had been
truncating for on a phone. The command menu became a capsule head overlapping a
lacquer box, and each row's kind mark sits in a recessed socket that takes the
**element** tint on techniques — the type colour is what a player scans for.

**One cursor, sliding.** The per-row `▶` became a single kunai that translates
between rows in 90 ms. N arrows fading in and out read as N widgets; one node
travelling reads as designed.

**Numerals.** One `<Num>` treatment everywhere: italic, tabular, stroked so it
survives a white-blown VFX frame. Numerals **never tween** — the value snaps to
what the server sent and only the bar animates, because a counting tween puts
numbers on screen that no event ever carried. Enemy plates read **percentages**
rather than absolutes: honest about what the client legitimately knows, and it
separates the two plate stacks without spending a second colour.

**Banners** became plates with four materials (round / beat / alarm / verdict)
instead of one rgba rectangle serving eleven different moments, and the
overshoot came down from 1.6 to 1.35 — at 1.5rem, 1.6 reads as a bug.

Balance untouched. Verified at 1440×860 and 390×844; reduced motion covers the
cursor bob and both panel entrances while keeping every information-bearing
transition.

## Round 15 — the stamina ladder (2026-08-11)

The stamina system existed but never bit. Measured across all 160 catalog
species, **83% of every kit move cost 14 or 18 EN**; the heavy band (52) was
used by **zero** moves and the medium band (32) by 5 of 717, because the bands
were cut at power ≤120 / ≤220 / >220 while authored kit power tops out at 172
(median 71). Two consequences, both fatal to the decision:

- **The biggest hit was also the cheapest tier**, so it was the most
  stamina-efficient move a pet owned — the strongest option was also the
  correct default, every round.
- Nothing ever reached the heavy band, so **no kit move ever got a hold or
  "swings last"** either. Pace and hold were as inert as price.

**What the reference model actually does.** Its technique costs track damage at a near-flat
rate — Scratch 20/4, Jaw Strike 60/9, Base Jump 100/22, Frond Whip 153/33, all
≈4.2–5.2 damage per point — across an ~8× cost range, against a pool where the
haymaker is roughly two thirds of everything you have, refilling at 5%+1 per
turn. An expensive technique is never *more efficient*, only more *immediate*.
What you buy is tempo; what you pay is the next few rounds.

**The ladder now.** Cost is linear in power (`SHOWDOWN_COST_PER_POWER`), and
every kit's biggest damage move is promoted to that pet's haymaker:

| tier | power | cost | % of a 105 pool | power per EN |
|---|---|---|---|---|
| jab (Swift Strike) | 34 | 12 | 11% | 2.83 |
| technique (median) | 71 | 26 | 25% | 2.73 |
| haymaker (median) | 105 | 49 | 47% | **2.14** |

The jab and the mid tier trade at the same rate — neither is a trap. The
haymaker is deliberately the *least* efficient move in the kit (a 1.3× premium
on top of the linear price), which is exactly what stops it becoming the
default: you are paying for the hit to land in one round instead of two. It
also swings last and cannot open the fight. All 160 species have one.

**Two things the simulator caught.** The haymaker was first scaled to a floor
off the rarity power ceiling, which gave every standard pet an identical
147-power finisher — that erased the kit-power spread the per-element damage
multipliers are balanced against, and **Fire ran to a 79.5% element win rate**.
Scaling each pet off its own top move instead keeps species identity and puts
elements back at 41–57%. Separately, a stronger move shortens fights: pace fell
to 4.7 rounds until the cost premium priced the haymaker as a real commitment,
which brought it back to 5.8 (band is 5.5–11.5).

`burn`/`dot` are excluded from promotion: their value is spread over later
rounds, so the haymaker framing does not fit and a round-one hold would be
strictly bad — you want the burn ticking early.

The AI was taught the same economy. It used to score raw power, which under
proportional costs would mean firing the haymaker at a full-health target and
then rest-looping; it now weighs what a cast *leaves* it with, and spends the
pool freely only when the hit closes the fight.

## Round 16 — the signature was the win condition (2026-08-11)

A completeness audit measured what the signature actually does. Against a
mirror matchup with the meter full, across all 160 species:

| | share of the target's HP bar |
|---|---|
| jab | 15% |
| haymaker | 45% |
| **signature** | **177%** |

**159 of 160 species one-shot a full-health mirror.** That is not an ultimate,
it is the win condition. Rounds 1–5 were a loading bar for the meter, and every
lever round 15 shipped — the linear cost curve, the 1.35× haymaker, its 1.3×
premium, its hold, its late swing — governed chip damage while one button ended
the fight. In 2v2 the splash deleted both opponents at once.

**Signature power is now 30% of the rarity ceiling, down from 72%** — 74% of a
health bar, 1.7× the haymaker. Decisive but survivable from full, so it wins a
fight you have already worked for instead of replacing it. The
`max(authored, synth)` floor became a plain `synth`: its own comment recorded
that the max never bound (authored raws are 90–152, the old synth 230–324) and
that only the NAME was meant to come from the authored move. Once synth came
down the max inverted that intent and left a tail of species still one-shotting.

**What the signature was hiding.** With a one-shot ultimate, fights were decided
by who charged the meter first, so per-element and per-role damage biases barely
showed in aggregate. Fixing it exposed both: Fire jumped to a **74.4%** element
win rate and defenders to **63.2%**. Neither table was wrong in principle — both
are stat normalizations for species lines that really are weaker — they were
just fitted to a regime that no longer exists. Both are now compressed toward
neutral by an explicit, documented factor (elements 0.4, roles 0.6) rather than
rewritten by hand, so the reasoning survives the next retune.

Final spread, the tightest the mode has measured: pace 6.5 rounds, elements
45.6–54.2%, roles 41.6–58.7%, judge 2.9%.

**Three bugs fixed alongside it:**

- **Overdraft HP was reported pre-shield.** `applyDamage` soaks through shields
  and returns what it dealt; the raw rolled figure was going on the wire. The
  client subtracts it straight off the bar and derives a KO from it, so a
  shielded overdraft drained the bar by damage that never happened and fired the
  full KO treatment until the end-of-script reconcile silently undid it. Every
  other number in the event is the dealt amount; this one is now too.
- **A dropped response on the settling turn was unrecoverable.** The session was
  deleted the instant the reward was written, so the retry found nothing and the
  client told the winner "no result was recorded" — for a fight they won and
  were paid for. The finished session is now retained to its normal TTL, which
  lets the retry hit the already-resolved branch that was written for exactly
  this case; the payout receipt keeps it idempotent.
- **The first frame of the mode was a dead button.** The lobby defaulted to 2v2
  while the starter grants one pet, so the only gold button did nothing and
  never said why. The format now defaults to what the roster can field, and a
  disabled CTA always states what would enable it.

## Round 17 — the pool actually binds, and the menu makes sound (2026-08-11)

**The pool was too big.** Round 15 built the ladder but left the pool at
80–125 (median 105), and at that size a mid-tier technique bought **five
consecutive casts against a 6.5-round fight** — you could throw your best
affordable move every single round and only run dry on the last one. A resource
that never binds is decoration, however carefully its prices are set.

The pool now scales to 0.74 of the old curve (median 78, range 65–85). Scaling
rather than re-deriving keeps the glass-cannon-to-war-tortoise spread exactly as
tuned; only the absolute size moves. What that buys, measured:

| | cost | share of pool | consecutive casts |
|---|---|---|---|
| jab | 12 | 15% | 14 — effectively unlimited, which is its whole job |
| technique | 28 | 36% | **3** |
| haymaker | 51 | **65%** | **1** |

The haymaker landing at 65% of the pool puts it exactly on the reference model's own
reference (33 STA against a ~50 pool). Simulated over 260 real fights, rounds
where a pet has **nothing** affordable went 2.5% → 10.3%: overspend and you pay
with an idle round. Balance held — pace 7.1, elements 44–55%, roles 40–59%.

**The menu makes sound now.** All 11 of the mode's audio calls were
playback-driven; the surface the player's hands are on for most of a turn-based
match was silent, and a disabled row was indistinguishable from a dropped
input. Cursor travel, confirm, cancel and *denied* now play, plus the timing
needle — the mode's only skill expression — which previously felt identical
whether you nailed it or let the sweep expire. All of it rides the existing
**procedural WebAudio** cues at lower gain and shifted rate, so the UI sounds
like the same instrument as combat and costs zero bytes. Haptics land on the
same events; absent on desktop and iOS Safari, which is the correct degradation.

**The result screen** — the last frame of every run, previously a bare scrim
with unstyled text under a fully-designed 2.4s banner — now carries the HUD's
lacquer-and-brass hardware: a display-font verdict plate, the reason and recap
on plaques, the reward as a struck pill, and recap rows that assemble in
sequence rather than appearing at once. Reduced motion covers all three.

## Round 18 — no round limit, no needle (2026-08-11)

**The round limit is gone, and so is the judge.** A fight ends when a team
falls. But deleting the cap could not ship on its own: measured with it lifted,
two pets that both Rest are a **fixed point** — Rest heals 4% of max HP and
costs nothing at an empty pool, so neither bar ever moves — 20,000 rounds,
still unfinished. And it is not a degenerate case. An all-in-HP pet holding any
of the catalog's 40 heal moves out-sustains incoming damage outright above
~1,700 x (atk/def) max HP: **87 of 100 real matchups never terminated over 600
rounds**. Stamina pressure cannot fix it either, because Guard and Rest are
precisely the two actions that still work at zero stamina.

**Attrition** replaces the cap. From round 14, every living pet bleeds a ramping
share of its own max HP at end of round (2%, 4%, 6%, …) while healing decays to
nothing by round 17. It hits both sides equally, so it never picks the winner —
it only guarantees there is one, and the fight is still decided by who was
ahead. It begins at the exact round the old cap used to fire, so the **95.7% of
fights that finish sooner play out completely unchanged**; what used to be an
arbitrary ending is now the point where the fight starts closing itself. All
three infinite-stall cases — mutual Rest, mutual Guard, and the heal-cycle
build — now resolve in **23 rounds**. The old FINAL ROUND banner survives as the
ATTRITION cue, so the mechanic announces itself.

**The timing needle is gone.** The "tap the centre" sweep, its ×1.1/×1.22
multipliers, the server clamp that bounded them, and the whole `timing` field on
both the command and the event wire. A damaging command now fires the moment you
pick a target — choose, click the creature, done. One consequence worth naming:
the multiplier was the last client-supplied number anywhere in the damage
formula, so removing it makes the engine's inputs entirely server-owned.

The AI lost its timing grades too (it used to land ×1.22 on champion supers and
on any lethal), which is a real difficulty reduction and is why pace moved 7.1 →
8.0 rounds. Rebaselined: elements 43.2–56.6%, roles 37.9–58.5%, nothing reaches
the simulator's 400-round guard.

**Known open:** assassins have drifted to 37.9% across this session's changes —
still inside the gate, but every change that lengthens a fight costs the glass
role, and the role damage table is not the lever (compressing it moved defenders
without moving assassins). That deserves its own pass.

## Round 19 — Rest stops healing, and the tables are re-fitted (2026-08-11)

**Rest heals nothing now.** It restored 4% of max HP, which the reference model never does —
checked against the wiki again: Rest recovers *stamina only*, and in the reference model HP
does not regenerate in combat at all. Ours was also doubly generous, granting
+22%+2 *and* still collecting the end-of-round +7%+2, for 29%+4 against the reference model's
20%+1 total. Rest is now the reference model's exact bonus — **+15% on top of the passive
regen**, for a 22%+2 total — and it buys stamina and nothing else. That invented
heal was also what made mutual Rest a self-sustaining fixed point, so removing
it makes the stall strictly more terminal (mutual Rest and mutual Guard still
resolve in 23 rounds under attrition).

**Then the balance tables were re-fitted, not nudged.** Removing the Rest heal
barely moved the spread on its own — the AI rests only when nothing is
affordable — and that exposed the real problem: the role and element tables were
still priced for a game that three separate changes had already replaced (the
signature nerf, the pool resize, the removal of the timing multiplier, each of
which lengthened fights and quietly taxed the glass roles). The tell was stark:
**trackers carried the lowest damage multiplier in the table (0.82) and won the
most (59.4%), while assassins carried a neutral 1.02 and won the least (37.1%)**
— the table failing at its only job, which is to price the statline each role
ships with.

Both tables are now fitted directly from measured win rates and written as
concrete values, not as a compression factor over the original — so the next
re-fit starts from what is actually running rather than from a 2026-08-07
baseline three regimes out of date.

| | before | after |
|---|---|---|
| roles | 37.1 – 59.4% (22.3 spread) | **47.2 – 52.4%** (5.2) |
| elements | 41.4 – 56.8% (15.4) | **47.5 – 54.1%** (6.6) |

Pace 7.9 rounds, nothing reaches the simulator's guard. This is the tightest the
mode has ever measured, and it closes the assassin drift flagged in round 18.

## Round 20 — the move VFX pass (2026-08-11)

An audit of the whole effect layer found the moves were barely differentiated at
all. The numbers:

- **20 of the 25 move kinds ignored the caster's element entirely.** A Fire stun
  and a Water stun were pixel-identical. The 300-cell kind x element matrix
  collapsed onto 18 sprites.
- **Every signature played one sprite.** `superCast` short-circuited first, so
  all 150 super cells resolved to `kaboom` — a lifesteal finisher and a pure
  damage finisher were the same frame.
- **A 34-power jab and a 300-power haymaker were identical.** There were exactly
  two burst scales in the game (2.4 and 3.6) and neither read the hit. The
  engine's whole jab/technique/haymaker ladder never reached the wire.
- **Rest detonated the caster's own element on its own head** — the kind ladder
  had no `rest` case, so a Fire pet catching its breath set off a fireball on
  itself.
- **A hit fully absorbed by a shield rendered nothing at all** — no number, no
  sound, no flinch. The attacker lunged and the victim reacted in no way.
- Burn, wound and the round-18 **attrition bleed** rendered one purple numeral
  and no paint whatsoever.
- Seven painted frame sets (60 frames) shipped in the bundle unreachable.

**The fix.** Kind now chooses the *silhouette* (what the move does) and element
carries as a *tint* on every burst, so all 150 cells read distinct without new
art. Collided kinds were split apart on the evidence that they mean different
things — stun off mark, confuse off slow, crush off plain damage, haste off
buff — using frame sets already in the bundle (`bighit`, `explosion`, `magma`,
`shield`, `none`). Supers keep their kind's shape and layer the blast over it.

Burst scale and duration now derive from the same damage fraction the body
reaction already used, multiplied by a new `weight` field the engine puts on the
wire (`light` / `normal` / `heavy`, derived from the move's own hold and
priority) — so the haymaker finally hits like one, and a KO or heavy blow layers
a second larger shell over the first. Absorbed hits show an ABSORBED read and a
shield flare; dots and attrition paint and flinch; the shield, taunt and
steadfast statuses got auras (the absorb pool the defensive game runs on was
invisible); and the two-aura cap now picks by authored importance instead of
engine push order.

**The mapping is now a pure module** (`lib/showdown-vfx-map.ts`) with a unit
test that sweeps the full matrix. It lived inside the three.js component before,
which is precisely why the most important table in the VFX layer could be this
wrong without anyone seeing it — the test caught one more collision on its first
run (a None-element Rest still shared a key), which is how Rest ended up
correctly detonating nothing at all.

## Round 21 — the battle theme, and the chase tiers stop being unmeasured (2026-08-11)

### The mode had no music of its own

Showdown played `startBattleMusic("standard")` — the same loop as every other
fight in the game. The flagship mode sounded like the thing it was meant to
replace. `pet-music.ts` now carries a third theme, and both entry points
(the intro and the post-swap resume) ask for `"showdown"`.

**Track:** `shinobij.client/public/music/showdown-lantern-duel.mp3` — "Lantern
Duel", 1:48, 2,552,915 bytes. Generated on Suno (the owner's account, Simple
mode) from this exact prompt, recorded here so it can be regenerated or
extended without guesswork — the same convention `docs/art-and-ui/pet-home-art-manifest.md`
uses for generated art:

> Instrumental battle theme for a shinobi creature-duel arena. Driving taiko and
> tsuzumi percussion, shamisen ostinato, low koto pulse, shakuhachi accents,
> dark brass swells. Confident mid-tempo groove around 128 BPM that loops
> seamlessly and sits UNDER gameplay - tense and propulsive but never busy or
> shrill, no vocals, no lead melody fighting the foreground. Lantern-lit night
> arena, ceremonial and dangerous.

The "sits UNDER gameplay" and "no lead melody" clauses are load-bearing: the
mode already has a dense SFX layer (menu, impact, KO, attrition), and a track
with its own hook fights it.

### The chase tiers were never simulated

The balance ratchet looped over `['standard', 'rare']`. **Legendary and mythic —
the tiers players actually chase — were never in the sample at all.** Extending
`RARITIES` to all four passed on the first run in 523ms, which is the good news:
the role, element and pace bands already held there. Nobody knew.

Then a per-species band was added on top, because aggregate role/element numbers
hide the thing that actually decides a match — *which pet you brought*. It
failed immediately: **Armored Polar Bear at 89.7%**, against same-rarity peers.

The cause was `BUDGET_DAMPING = 0.6`. Species stats are pulled toward their tier
median by `(reference / budget) ^ damping`, so at 0.6 a species carrying 1.33x
the median budget kept a meaningful slice of it. Raising damping to **0.78**
closes it — but it also invalidated the role and element tables, which had been
fitted against the old damping. Both were re-fitted from measurement:

| | before | after |
|---|---|---|
| elements | 44.0–60.6% (16.6pp) | 47.6–53.4% (5.8pp) |
| roles | 44.7–53.7% (9.0pp) | 48.5–51.2% (2.7pp) |

Fire had been the worst offender and it was a self-inflicted double-dip: it held
both the highest damage multiplier (1.13) *and* the lowest damage-taken (0.88),
so it hit hardest and was hit least. Both sides were corrected, not just one.

**What is still honest to state:** four legendary species remain outside the
25–75% comfort band (Storm Wyvern 84.5%, Storm Roc 79.3%, Glacier Wolf 24.1%,
Umbra Fox 22.4%), inside the 15–85% hard band the gate enforces. Their win rates
track raw catalog budget almost perfectly (1.26x median → 84.5%, 0.86x → 22.4%),
so the residual ~5% uniform stat edge left by damping still compounds across an
eight-round fight. Note the simulator runs the *same* AI policy on both sides,
which makes it close to a pure stat race and overstates how deterministic this
is in real play — a human picks targets and spends stamina differently. Closing
the gap further means either damping so hard that species identity disappears,
or per-species kit work, which is the existing follow-up.

## Round 22 — Showdown becomes practice, and the soft-lock is closed (2026-08-11)

### Picking your own opponent is sparring, so it pays nothing

**Owner ruling.** Rewards belong to the fights the *world* starts — a sector
wanderer jumping you, a Hollow Gate pet battle, clan and sector war. Choosing a
tier and an AI team on demand is practice, and practice pays nothing.

It had been paying: `max(20, level * 2)` ryo per win, up to a **100 wins/day**
shared cap. Now it pays zero, via a `rewardEligible` flag **sealed into the
session at start** rather than a hardcoded zero — Hollow Gate, sector ambush and
the war modes are slated to migrate onto this engine, and they *do* pay, so the
settle path has to keep working for an eligible caller. Every start today passes
`false`, and a test asserts no start path passes `true` until such a caller
exists.

The part that is easy to get wrong is the counters. A practice win must move
**neither** `dailyPetWins` **nor** `totalPetWins`, because:

- `totalPetWins` feeds the public `pets` leaderboard (`api/player/_public-index.ts`),
  the `pet-100` achievement (`api/achievements/_catalog.ts`) and a sector quest
  metric (`api/sector/_questbook.ts`) — a free, unlimited mode incrementing it
  hands out rank and achievement progress for nothing;
- `dailyPetWins` is the shared 100/day allowance — burning it on fights that
  never paid would *cost* the player their real faucet.

So the guard returns before the save lock: no lock, no write, no receipt. The
result screen says "Practice match — no ryo, and no daily wins spent" outright,
because a win that pays nothing and *says* nothing is indistinguishable from a
failed payout.

This also incidentally closes three audit findings for this mode: the payout
can't double-pay through the 64-entry receipt ring, can't be lost when the
settle throws, and can't ride the unfloored `dailyPetWins` counter — because
there is no payout. **Those holes remain open in the legacy coliseum**
(`api/pet/battle-result.ts`), which still pays through all three.

### The Overdraft rule could strand you forever

`promptable` filters out any pet that will lose its next action. A stunned pet
is still asked (it may rotate out); an overdraft-**winded** pet may not rotate,
so it is skipped. That filter can legitimately return **empty** — and the
command deck is gated on a `commander` drawn from it, while the *only* call to
`submitRound` lives inside `pushCommand`, which the deck owns.

Empty promptable therefore meant: blank bottom bar, no Attack, no Guard, no
Rest, no Switch, no waiting text, and no way to advance the round. The only
surviving control was Forfeit — so the escape from the soft-lock was to throw
away a fight you might be winning. Overdraft your only pet in a 1v1 and you were
there, which makes this the tutorial-level lesson of the mechanic, not an
exotic edge.

There is no decision to take when nobody can act, so the round now resolves
itself on an empty draft (the engine already defaults missing commands to a
guard its winded/stun branch discards — the same reasoning `pushCommand` uses
when it omits skipped pets), behind a short delay and a panel that names the
reason, plus a manual "Resolve round" button that must never be the only way
out.

The filter moved to `lib/showdown-turn.ts` as a pure function specifically so
the empty case is testable. It could not be seen before: it was a local `const`
inside a 2,300-line component, which is exactly how a reachable soft-lock ships.

## Round 23 — the harness and the guide catch up (2026-08-11)

Two of the mode's explaining surfaces were still teaching the game as it stood
before round 18, which is worse than teaching nothing: one is the only tool for
iterating the presentation layer, and the other is what a player reads when the
battle does something they did not expect.

**The dev harness was still simulating the judge.** `/showdownpreview.html`
ended any fight that reached round 14 by comparing HP percentages, so the one
place a designer can watch the mode without a backend played a mode that no
longer exists — and it never once showed the attrition tail that replaced it.
The rest of its mock had drifted the same way: `Rest` healed 32 HP (round 19
took the heal away), the EN bar was a decreasing literal rather than a pool,
and a win returned `reward: 84` with a ryo balance for a mode that has paid
nothing since round 22. It now runs the contract instead of remembering it —
stamina spent per move and regenerated at the contract's own rates, Rest as
stamina-only, overdraft charging HP and the next action, the bench filling a
fallen slot at round end, attrition bleeding from `SHOWDOWN_ATTRITION_START`,
and a `practice: true` settlement. Damage stays a harness fiction (the formula
is server-only) but is now a share of the target's bar scaled by the chosen
move's power, so a mock fight lasts about as long as a real one and the
attrition beat is reachable rather than theoretical.

**The in-game guide was still teaching the round limit.** The Pet Battles guide
told players "at the round limit the judge awards the win to the team with more
remaining HP, and a tie goes to your opponent" — a rule with no code behind it
for five rounds, and one that would make a player defend a lead that no longer
wins. It now describes attrition, states outright that Rest heals nothing, and
carries the practice payout so a win that pays zero is not read as a bug. The
switch line was also overstated: an attack aimed at a pet that rotated out lands
on whoever is still standing in its place, which in 2v2 is not always the pet
that came in.

## Round 24 — items fire, opponents dress for their tier, and the shell grows up (2026-08-11)

The audit round: five workstreams landed together, four of them closing
confirmed defects from the adversarially-verified gap audit.

### Battle consumables fire (owner ruling)

The 960–1,600 ryo one-use items were completely inert here while the Pet Yard
promised they fire in 1v1 and 2v2. All six now work, each hooked where its
trigger actually lives: dodge/mitigate/thorns in the attack resolution (the
attacker is in scope, so thorns can route back through `applyDamage` and be
answered by the attacker's own endure), endure/lifeline in damage application
(after the shield soak, so the number on the wire is the number the bar loses),
cleanse in `addStatus` (refuses the incoming control and purges what is already
stuck). Every charge is single-use; the reaction is its own `consumable` event
beat so a save is narrated after the blow that provoked it, never before.

**The spend rule rides `rewardEligible`:** the effect always fires, but the
item is only struck from the save in a reward-eligible session. Practice is
where a player tests a build — burning a 1,600 ryo item for a mode that pays
nothing would make equipping one strictly irrational, so today (every entry is
practice) nothing is ever consumed. `showdownConsumableSpends(session)` is the
helper the first live caller wires into its start path; committed at battle
entry, matching how the legacy summon path burns the item. The equipped item
shows as a green chip on the pet's plate, published only while a charge
remains — the chip vanishing IS the spent indicator.

### AI opponents carry the identity layer, laddered by tier

Every opponent was a bare statline; the player's own trait/gear layer was never
mirrored back. The ladder is now legible: **scrapper** fights bare (a template's
own trait is stripped — clean fundamentals), **warrior** carries a trait,
**champion** carries a trait AND a PvP gear proc. Pools are drawn from the real
player-side catalogs, filtered to pieces with a *visible* in-combat beat
(Aggressive/Guardian/Battleborn/Swift; shield/lifesteal/execute/poison/
last-stand gear) — the point is teaching by example, and a silent stat nudge
teaches nothing. Draws come from the session's seeded RNG; the trait is a name
only (player traits bake their stats in at acquisition, so granting the AI the
in-combat behavior without a second helping of stats keeps `TIER_GROWTH_SHARE`
the only stat lever).

### The takeover became a real modal

Tab is trapped inside the overlay (with a visibility-aware stop list, since the
fixed takeover nulls `offsetParent`), focus returns to the opener on unmount,
and Escape peels exactly one layer — forfeit prompt, then targeting, then the
technique list — and never concedes. A screen-reader live region narrates each
beat at the moment of contact via `describeBeat`. The three full-screen panels
(result / expired / forfeit) collapsed into one precedence-ordered `panel`
discriminant: a finished fight always beats a pending forfeit prompt, and
`concede()` re-checks `battleDecided` at the click so the button can never
throw away a fight that resolved under it.

### A failed submit holds the round

A server 500 used to silently discard a full 3v3 draft — six decisions — behind
a suppressible caption. The orders are now kept verbatim (`failedOrders`), the
deck stands down behind an explicit failure panel, and retry re-sends exactly
what was chosen; "revise" reopens the deck on the last pet with everything
before it intact.

### Landscape and short viewports

The CSS had exactly one layout breakpoint (559px) and no height handling at
all, so on any landscape phone the whole command deck rendered below the fold —
unplayable until rotated back. There is now a 979px tier plus `max-height`
tiers (700px/480px) built on a measured `--sd-deck-max` budget: the arena band
yields first, the readouts second, and the deck last, scrolling INSIDE its
budget rather than pushing off-screen. Plate rows stop wrapping (height must be
constant for the budget to hold) and scroll sideways instead.

### Refresh-resume actually runs

The resume was built in round 13 and never once fired: `lastScreen.v1` already
remembered the screen, but `RESTORABLE_SCREENS` rejected it, so every mid-fight
reload was dumped in the village while the fight sat live on the server for 45
minutes. `petShowdown` now follows the Battle Towers precedent (server-owned
session, screen re-fetches by id on mount). The breadcrumb moved to
localStorage — sessionStorage dies with the tab, which is precisely the crash
case the crumb exists for — TTL-bounded to the session's own 45 minutes and
bound to the account name. A FINISHED session found on resume is *claimed*, not
resumed: re-posting an empty round re-reads the settlement idempotently, which
recovers the paid-but-never-shown win the audit flagged. (Deliberately NOT the
`BattleLockKeeper` route: `battleResumeStateExists` treats an unknown lock kind
as the cleared-localStorage loss and would hospitalize the player for reloading
a practice fight.)

### The shared reward machinery is hardened

Showdown pays nothing, but the legacy coliseum pays through the same paths, so
they were fixed at the source: `dailyPetWins` got the same same-day monotonic
floor `dailyMissionsCompleted` already had (a stale second tab's autosave could
silently reset the 100/day cap — the manifest now marks it server-clamped);
the win payout became exactly-once for real (the in-save receipt window derives
from the cap instead of undercutting it at 64, and every paid settlement also
writes a durable 24h `pet:battle-paid:` nx-marker placed AFTER the paying
write, so a receipt can no longer be flushed inside the window it must cover);
a settled session's lease is stamped only by the turn that actually finished
the fight, so a paid session can no longer be kept warm and re-cashed; and
`state`/`forfeit` got the rate limits every sibling endpoint already had. Each
protection was verified by deliberately breaking it and watching its test fail.

## Round 26 — the playback race, the tunnel, and the PvP clock (2026-08-12)

### Every fight was playing without its effects — a race, not missing art

The owner's report was "there doesn't seem to be any visual effects," and the
art was all there: 27 painted flipbook sets, projectiles, a spawn system, an
impact composition. Instrumenting the beat player found the real defect:
`submitRound` flips the phase to "playing" BEFORE the server answers, and the
beat player's script-exhausted branch fired instantly on the stale queue,
reconciled, and handed control back to "command" — so the arriving script
landed in the wrong phase and **never played**. When the previous round's
script was still queued, you briefly watched LAST round's beats instead.
Round 1 was always silent; every later round was one script behind.

Fix: an in-flight hold (`submitInFlight`) the exhausted branch respects — the
empty-queue moment between submit and response is the anticipation hold, not
the end of a script — plus the stale queue is dropped at submit so it can
never replay. Verified by tracing beats: round 1 now runs
roundStart + all four actions, 8 VFX spawns, from the very first fight.

Two punch-ups landed with it: contact now reads in anime grammar (a hard white
flash the frame the hit lands, the element burst blooming through it 60ms
later), and the arena's backdrop ring — which covered only 1.6π of arc — is
closed and capped, so the action camera's off-axis cuts no longer stare into
raw void.

### The bench leaves the building

Reserves used to stand in the wings on screen. Owner ruling: off. The bench
now parks OFF-STAGE at the tunnel mouth past the arena rim, undrawn while at
rest — the roster only exists on the field. A chosen reserve pops in at the
tunnel and GALLOPS across the arena to its slot (the fighters' walk-home chase,
~9 units in about a second); a pulled pet gallops off and vanishes. No new
animation system — the staging IS the animation.

### Turn order, verified against the ask

The owner asked to "make sure the speed stat dictates turns." It does, and it
is exactly the reference model's shipped model: the engine sorts every round by
`effectiveSpeed × movePriority` (a low-priority move halves you, a high one
multiplies you up) with a hair of seeded rng as the tiebreak — highest
effective speed acts first, every pet acts once, next round. The EST. ORDER
strip previews it live against the draft.

### The 45-second PvP clock (scaffolded, dormant)

Owner ruling: PvP rounds get 45 seconds to commit orders.
`SHOWDOWN_PVP_TURN_SECONDS = 45` in the contract; sessions seal a `pvp` flag
(false on every AI entry — practice has no clock, a timer there punishes
reading your own kit); the ENDPOINT stamps `turnDeadlineAt` at start and re-arms
it on every resolved round (the engine never reads a wall clock), surfacing
`turnDeadline` on the state view. The client renders a MOVE
TIME chip that goes hot for the last ten seconds and locks the round in as
drafted at zero — the engine defaults every missing order to guard. When live
PvP lands, its start path seals `pvp: true` and the turn handler must also
resolve a lapsed round with defaults for the absent side (one deadline check;
noted at `armTurnDeadline`).

## Round 27 — full reference parity: the split, STAB, real Synergy, two conditions, and the judge returns (2026-08-12)

Owner ruling: "we are doing them all." Every mechanic derives at SEAL time from
existing data — zero catalog or storage changes, so nothing outside Showdown
moves.

- **Physical/Special split.** Move CLASS derives from kind (contact kinds
  physical, elemental casts special, no-hit kinds status); pets derive a
  special ATK/DEF pair from their ROLE (`ROLE_SPECIAL_LEAN`: sages cast harder
  than they swing, assassins the reverse). The physical pair is byte-identical
  to the old stats, so all prior tuning still describes the physical game.
- **Per-move elements + STAB (1.15).** Kit/signature techniques carry the
  pet's element and earn the same-type bonus; **Swift Strike seals Neutral** —
  no STAB, wheel-neutral both ways, making the basic the safe jab into a
  resisted matchup (the wheel and the effectiveness label now key off the
  MOVE, not the pet). STAB at the reference model's 1.5 over our 1.5/0.75 wheel would decide
  fights on typing alone; 1.15 measured well.
- **Synergy is a technique property.** Each elemental technique seals a
  partner element (the one it beats — wind fans the fire); a FIELDED ally of
  that element empowers the cast. Partner-driven, so the lobby can build for
  it; replaces the old target-relative rule. Surfaced on the pill tint, the
  inspector ("Synergy: a fielded Wind ally empowers it") and the SYNERGY banner.
- **Two conditions + interactions.** A third condition evicts the oldest;
  burn↔freeze cancel, haste shakes off slow/movelock. Shields/barriers/taunt
  bookkeeping sit outside the cap (the reference model keeps barriers outside statuses too).
- **The judge returns at round 25** (`SHOWDOWN_TURN_CAP`), overriding round
  18's no-limit ruling by explicit owner decision. The reference ladder verbatim:
  pets left → total HP% → total stamina% → speed arrow (the session's seeded
  coin, so replays judge identically). Attrition still bleeds from round 14, so
  rounds 14-25 are a closing fight, not a stall into the ledger. The round
  readout shows /25 again and a judged end banners its rung.

**Re-fit after the mechanics landed** (they moved the meta, as expected):
elements re-fit to **48.6–51.2%** (tightest ever: Fire 1.11/Water 1.11/Wind
1.11/Earth 0.84/Lightning 0.97), assassin special lean softened 0.88→0.94
(special-heavy assassin kits — Eclipse Kitsune 11% — were double-punished),
and the three mythic-assassin override openers reclassed `damage`→`crush`
(Stormfang Dive / Raijin Claw / Abyssal Rend are contact moves; flavor and
class now agree). Roles 47.9–52.8, pace 7.5, species hard band 15-85 holds
with 6 comfort outliers against a budget of 14.

## Round 34 — the art round (2026-08-13)

Owner call: "we need epic vfx like the big monster battlers" (the reference is a
signature water attack where the element takes over the FRAME, floor included), then mid-round: "make a whole
new arena with a crowd, we can't take shortcuts" and "there are 2 different vfx
firing — one cheap on the pet, one better but mid-screen — do better."

**The generated-art pipeline** (`scripts/gen-showdown-vfx.mjs`, gpt-image-1,
same key resolution as gen-story-art): ten epic sprites into
`assets/fx/epic/` — five painted STRUCTURES (tsunami wall, firewall, tornado
column, quake spires, storm bolt; transparent, 1536px, high) and five FLOOR
TAKEOVERS ("the arena floor becomes the element": ocean, magma field, flattened
cyclone, fractured stone, storm-charged ground) — plus five full ARENA
backdrops with the crowd PAINTED IN (`assets/coliseum/<stage>-bg-crowd.webp`),
replacing a composited crowd-band attempt the owner rejected. Legacy screens
keep the original `-bg` art; only Showdown's STAGES repoints.

**Renderer**: SetPieceLayer grew `sprite` (single hero texture vs flipbook),
`dur` (strobing bolt strikes), `sway`/`puls`/`flip`, `add`; painted art renders
NORMAL-blended (additive blows the foam/flame values out), bolts opt back into
additive. FLOOR_TAKEOVERS lays the disc flat over the whole arena during
staged casts (full presence on supers, 0.55 on heavies) — the single biggest
ingredient of the reference look. Set-piece air: 900/1600ms → 1150/2100ms.

**Two bugs the owner's eye caught**:
- *Detachment*: set-piece meshes were positioned INSIDE the drei Billboard
  group — the billboard rotates about its own origin, so any off-axis camera
  ORBITED the art away from its victim (the "better vfx mid-screen"). Group
  moves to the world point now, mesh at local zero; hero sprites also face the
  lens fully (yaw-locked planes collapsed to an edge-on smear in the high
  enemy-side shots).
- *Double impact*: a staged cast fired the hero piece AND the small on-pet
  flipbook stack (element burst + super element + lightning bolt). Staged casts
  now fuse them: one bigger detonation timed to the piece's ARRIVAL (wave
  breaking, eruption cresting); the flipbook extras only run where reduced
  motion suppressed the piece.

Verified live on the bench (in-page timed canvas captures through both
signatures): magma floor + converging flame sheets + painted crowd for Fire;
flooded arena + curling crest + pinned contact flash for Water.

## Round 35 — the volumetric round (2026-08-13)

Owner: "we need the vfx to be more 3d and impactful — they look okay from one
angle and awful from another. AAA quality, use whatever you need."

**`PetShowdownVfx3d.tsx`** — every element's set-piece is now real 3D
structure that parallaxes from any camera, with the painted art demoted to
accent layers (mother-wave backdrop, spray, dust, spark pops):

- **Water**: a curved wave SHELL (open cylinder arc, procedural water canvas
  texture with scrolling climb + foam crest) sweeps the lane and curls over
  the victim; a second shell crossed at a slight yaw keeps it a volume when
  the camera looks down the lane. Spray points at the break.
- **Fire**: a crown of 6/9 flame cards ringing the victim, each mapped to a
  different u-slice of the painted firewall so it never reads as clones;
  rising ember points.
- **Wind**: two counter-rotating open CONES with slanted procedural wind
  bands — real rotation about the column axis, debris orbiting.
- **Earth**: real rock meshes — cones with seeded radial vertex displacement
  (perfect cones read as paper pyramids in close-ups), dark granite
  MeshStandardMaterial shaded by the arena lights, staggered eruption,
  sink-back at the tail, dust burst.
- **Lightning**: procedurally jagged 3D bolts (CatmullRom TubeGeometry core +
  glow + fork) that STROBE — two strikes on heavies, three walking down the
  lane on supers; spark burst.

Every staged cast also fires a transient element-colored POINT LIGHT (the
pets and floor visibly catch the glow — the single strongest "it's in the
scene" cue) and an expanding additive ground shock ring at the strike.

All shapes/particles seed from `spawn.key` (mulberry32) so replays render
identically. React-compiler discipline: geometry/textures are never mutated
through render-scope bindings — every per-frame write goes through refs
(`points.current.geometry`, `mat.current.map`).

Harness gained `?elements=A,B,C,D,E` (remaps lineup elements in order:
player0, player1, bench, enemy0, enemy1) so every element's volume and
Overdrive is reachable from one session. Verified on the bench across
multiple camera angles: wind cyclone floor + vortex-wrapped victim, earth
spire cage from side AND wide cameras, water shell + mother wave + flooded
floor, fire crown + magma floor; the bolt verified via its strike residue
(spark hits on the victim) — its windows are sub-second even under ?slowfx.

## Round 36 — the tempo and the pick (2026-08-13)

Owner: "AAA polish on the effects, put beats in between the moves so they
don't attack while the move is still going" + "the attack goes onto the same
pet every time, not the one we select."

**Tempo — staged casts own their whole choreography.** `beatDurationMs`: a
signature beat was 3300ms but its piece runs strike(0.55×beat)+2100ms — the
next actor wound up 600ms before the tsunami landed. Now super 5400ms
(strike 2970 + piece 2100 + ~330ms settle of stillness), heavy 3400ms
(1870 + 1150 + ~380ms). The camera hold extends with the beat, and the
arena goes quiet before the next windup — the classic monster battler rhythm.

**The pick — a review-bench lie, not an engine bug.** The REAL path was
verified correct end-to-end (client sends the picked targetId → endpoint
sanitizes it through → engine `resolveTarget` honors it, taunt aside). The
harness MOCK always hit the first living enemy — every earlier bench session
"confirmed" targeting only because we happened to click slot 1. The mock now
mirrors resolveTarget (requested id if alive, else first living); verified
by plate math — picked-slot-2 Fire Overdrive: Mist Ferret 80%, Blue Frog 90%
(splash only).

**Polish**: canvas edge fades on the wave shell's lane ends and the vortex
funnel's mouth/skirt (hard rims read as paper cuts / lampshades); the
lightning piece light now STROBES with the shared bolt-strike schedule
(slams inside each window, 0.18 ambient charge between) instead of glowing
evenly; flame crown cards run a warm tint ladder (#fff/#ffd9a0/#ffb27a) so
the blaze has heat depth; the wave shell rocks gently as it sweeps.

## Round 37 — the ceremony round (2026-08-13)

Owner: "do them all, AAA level, no shortcuts" (the six reference-gap items).

**Species performance layer switched ON.** The 23-style hero-pose vocabulary
(`pet-hero-moves`: pouncer-stalk, charger-drive, dragon-overrun…) authored for
the coliseum was never wired into Showdown — every pet fell to the generic
EMPTY_POSE. The fighter now derives a BASE style (idle/dash personality) per
species and a PER-BEAT style from the acting move's name/kind, so a crush
pounces, a cast rears and a signature looms differently per family. On top:
`attackPace` scales the authored attack take by move weight (jab 1.3×, heavy
0.75×, signature 0.55× — it crawls majestically across its long beat).

**The killing blow's ceremony**: 640ms contact freeze, the manga impact frame
(white core + radial speed lines + backdrop-filter desaturation, DOM overlay,
reduced-motion never mounts it), hardest shake, `ko` + delayed `crowd` SFX,
+900ms of beat air for the fall and the silence after.

**The stands erupt**: CrowdEruption — 160 confetti points bursting inward off
the bowl rim on landed signatures and kills (the existing light punch surges
the painted crowd on the same clock), plus the roar sting.

**The arena remembers**: ScarLayer — signatures and kills leave ragged
element-rimmed scorch decals where they land (cap 10, ~100s bleach-out);
ResidueFx — after a signature's set-piece clears, its element lingers ~7s
(embers climb, wet sheen, charge ticks) at the impact site.

**Connective tissue**: damage numbers carry weight (hits ≥18% of the bar slam
in via `.big`); the super strike breathes a dark vignette at the frame edges;
switch-ins land with a dust pop under the arrival; each stage carries weather
(frost snowfall, grove leaves, volcano ember climb, storm sky flashing
distant lightning); physical presence follows rarity (mythic ×1.13,
legendary ×1.07, rare ×1.02 — model group only, HUD/rings untouched). The
HP ghost-drain ask was already shipped (the plate `chip` layer).

Harness: `?glass` (enemies open at 30% HP) makes the KO ceremony reachable
from one order. Verified on the bench: the lethal-Overdrive frame (magma
floor + flame crown + dying flash + full crowd) and the aftermath (the body
stays where it fell while the fight continues). Balance instruments run
unchanged — everything here is presentation; no kit or engine numbers moved.

## Round 38 — stillness and aliveness (2026-08-13)

Owner: "still far off AAA — pets have a ton of motion in their models, USE
it; a few more beats between moves, the enemy moves during the surf still."

**Why the pets were statues**: the authored attack take presents as three
clip windows (windup 0-34%, strike 34-74%, recover 74-99.5%) and PAUSES at
each boundary. Under round-36's long beats a 3s windup froze the skeleton
after ~800ms of motion, and "recover" held a frozen pose to the beat's end.
Fixes: the coil now begins a fixed ~900ms before commitment — everything
earlier is the species' LIVING idle (the hero-pose stalk/loom personality,
now per the acting move's style); after recovery (84%) the pet returns to
idle while its element finishes. And a LIVING IDLE quirk: the roster's
never-used idle_2 take breaks the idle loop for one cycle every ~9.3s,
phase-hashed per species so a field never syncs.

**Why the enemy still moved during the surf**: round 36 counted the piece's
fade tail as settle — the wave was visibly dissolving when the next windup
began. Beats now hold the piece PLUS real stillness: super 6400 (strike
3520 + piece-with-fade 2100 + ~780ms still), heavy 4100, normal 2700, KO
air 1100. Verified at 1× by frame sequence: super → empty quiet arena (wet
residue rings only) → then the enemy's action.

**Punch**: toneMappingExposure 1.12 (deeper blacks against the painted
arenas; VFX materials are toneMapped:false and keep their raw values);
Bloom 0.55→0.85 with threshold 0.62→0.52 (the volumetric layer is built on
additive light and most of it passed unbloomed). Desktop-only gate and
reduced-motion exemption unchanged. Harness gained `?capture`
(preserveDrawingBuffer without the slow-mo stretch) so in-page frame grabs
can verify REAL pacing.

## Round 39 — the reference grammar (2026-08-13)

Owner supplied eight monster-battler reference stills + ruling: NO crowd
audio ("unnecessary clutter") — focus movesets, VFX, gameplay. The reference
game released 2026-04-08; research: we beat it on spread simultaneity and arena
variety; its edge was per-move identity + weather-as-state + full-frame
takeovers. This round ports that grammar:

- **Casting glyph + charge orb** (the casting frame): during any ranged
  channel, an element-tinted runic circle spins under the caster while a
  swelling orb with two counter-rotating rings and spiral-in sparkles holds
  at chest height. Both read the beat clock — replays identical.
- **The charge DIM**: stage lights fall to 40% during a signature's channel
  (70% for heavies) and release AT the strike — the arena goes dark around
  the caster's glow, then detonates.
- **Full-frame ELEMENT flash**: the super's white pop is now the move's
  color as a soft radial (the whiteout/orange-out takeover), 560ms.
- **Element climate** (their persistent weather): the last landed signature
  holds the field — faint floor sheen, drifting motes, tinted light — until
  another signature replaces it.
- **Per-kind move accents** — the MOVESET reads: crush slams a ground ring
  with debris, wounds slash red crosses, debuffs press dark rings down,
  buffs/heals lift bright rings, stuns orbit stars, pushes shove a wave,
  shields flash a dome, DoTs drip.
- **Impact streak-throughs** (the impact frame): heavy/super/KO contacts
  throw long element streaks that slice across the frame + a ground glow
  disc; crushes and Earth heavies kick real tumbling debris chunks.
- **Super-effective is physical** ("the screen practically vibrates"):
  a harder, longer shake rides the type-win banner.

Verified on the bench at 1×: the fire super's channel (glyph + orb rings +
takeover), the strike flight, and the climate holding the arena warm after.

## Round 40 — corrections and depth (2026-08-13)

Three owner rulings landed mid-round:
- **Crowd-integrated backdrops REVERTED** ("the people watching art style
  looks stupid"): STAGES points back at the original `-bg` scenery; the five
  `-bg-crowd` files are deleted and the generator's arena block is retired
  with a do-not-re-add note. The crowd exists only as confetti moments.
- **The light-shaft reference still is a stat-up buff** — the vertical light-shaft
  cage moved from big-hit impacts to the stat-up accent (buff/haste; heals
  keep soft rings). Fixing that exposed a real bug: kind accents were
  spawned inside the damage>0 branch, so an actual buff (0 damage) could
  never fire its own accent. Accents now spawn per-target for ANY landed
  effect (damage, heal, or applied); streaks/debris stay damage-gated.
- **Send-out ruling**: run in, run out, no ball ceremony — already the
  shipped behavior (gallop-in + tunnel-out + landing dust); pinned so no
  one adds flourish later.

Depth work from the new Surf reference: the water floor takeover carries a
deep-blue multiply tint (`#9cc4de`) — reference water is dark under its
foam, not turquoise; the wave shell's crest END and base now feather out
(the arc's last texture column drew a hard line across the frame); and
NEAR-FADE everywhere — set-piece layers and wave shells dissolve as the
camera closes inside 2-4 units, so an action cut landing inside a piece can
never show a textured plane edge-on as a pane of glass.

## Round 41 — the construction change (2026-08-13)

Owner: "yes do all 4" (the VFX-ceiling tiers). Three of four landed:

**Tier 1 — shader-driven volumes** (`lib/showdown-volume-shaders.ts`): the
flame crown, wave shells and vortex cones now COMPUTE their surfaces — fbm
flames that lick and erode per-card, water with analytic edge feathering
(no rectangle can ever show) and living foam, wind bands that shred into
turbulence. The painted-texture versions and their canvas helpers are gone.
uTime is the piece clock; uniforms are driven through mesh refs only.

**Tier 2 — GPU particle density** (`lib/showdown-gpu-particles.ts`): whole
trajectories computed in the vertex shader from seed attributes — 900
spray droplets on the water super, 700 embers on fire, 500+ sparks/dust on
the others, at one uniform write per frame. Bounding spheres oversized so
frustum culling can't blink a cloud out.

**Tier 3 — the lens** (`lib/showdown-post.ts` + ShowdownPostStack): god
rays streaming from the charge orb's core through the dimmed channel, a
custom 8-tap radial ZoomBlur pulsed at strikes, chromatic fringe on the
shake envelope — all resting at ~zero between contacts, desktop-gated with
Bloom. ⚠Built on RAW `postprocessing` classes composed as primitives: the
r3f wrapper components JSON-stringify props and CRASH on an Object3D sun
(circular scene graph).

**Tier 4 — Blender-baked sim atlases: BLOCKED.** The Blender MCP bridge is
configured but Blender isn't running. Open Blender with the addon enabled
and the fire-smoke and water-spray bakes can run.

Verified on the bench: the zoom-blur strike rush (the whole frame streaks
into the contact), the ferret engulfed in living shader flame over a
magma-webbed floor, and the seamless shader wave arcing the flooded arena.

## Round 42 — the Blender bake (2026-08-14)

Tier 4 of the ceiling plan, unblocked by standing up our own Blender-side
MCP server (the Claude extension ships only the bridge; the addon protocol
is null-delimited JSON execute/reply, replicated in ~100 lines and launched
with `blender.exe --python`; the accept loop must swallow Windows socket
resets or one bad handshake kills the listener).

Two Mantaflow bakes, rendered in EEVEE with transparent film and ingested
as standard `NNN.png` flipbooks (the loader picks up new folders with no
code change): `fx/plume/` — 48 frames of simulated fire-smoke (res-112
domain, flame blackbody at 3400K) at 176 KB total; `fx/mist/` — 36 frames
of white mist burst at 37 KB. The honest division of labor: sims render
the SOFT elements (smoke body, mist) where their realism helps; flames and
water stay procedural where crisp stylization wins. Wired as
normal-blended SUPER accents — a new `normalBlend` layer flag, because the
flipbook layers were additive-only and additive erases dark smoke.

Blender gotchas recorded: `bpy.ops` need `temp_override(window/area/
region)` from timer context; 4.5 names the modifier `FLUID`; a volume-only
material renders an opaque black surface in EEVEE (link a Transparent BSDF
to Surface); Principled Volume attribute names are STRING INPUTS
(`inputs["Temperature Attribute"]`), and the flame grid is `flame`;
`fluid.free_all` with noise enabled segfaulted the process — rebuild the
rig instead of mutating a baked domain.

## Round 44 — the variety pass: weather, Protect, and a kit for every pet (2026-08-14)

Owner: research the reference movepools, then rebalance every pet with
more variety — buffs/debuffs, Protect, weather that actually boosts its
element.

**Research** (weather guides and the reference model technique wiki): the current
monster battler runs full competitive weather — sun boosts Fire and weakens Water, rain the mirror,
each set by a move, fixed duration, *the newest setter overwrites*; Protect
blocks the turn and gets less reliable when chained. The reference model contributes the
class split (status techniques that only change board state) and the
two-condition rule, both of which we already run.

**Why a variety pass was needed, measured**: across all 145 species the
authored kits are 159 damage techniques against 25 debuffs, 10 DoTs and a
single absorb — and most pets field only one or two kit moves at all.

**The derived-utility rule.** The standing rule is DERIVE AT SEAL (those same
jutsus drive the arena, Hollow Gate and the war modes), so no catalog kit was
edited. Instead every pet is handed one derived utility keyed to its role,
named for its element, graduating with rarity:

| role | standard/rare | legendary/mythic |
|---|---|---|
| defender | protect (Stonewall, Tidewall…) | same |
| sage | weather (Downpour, Heat Haze…) | same |
| assassin | buff (Kindle, Swell…) | mark (Cinder Mark…) |
| tracker | debuff (Undertow, Sandblind…) | slow (Mire, Ashfall…) |

The authored kit keeps its first three techniques, so the deck is exactly the
size it was. Result: 136 of 140 sealed species gained a tactical option, and
the kind spread went from damage-dominant to protect 36 / weather 33 /
debuff 65 / mark 27 / slow 25 / buff 31 / heal 31 / barrier 28.

**Weather** (`SHOWDOWN_WEATHER_*`): a setter turns the arena to the caster's
element for 4 rounds, boosting that element ×1.18 and dampening the element
that counters it ×0.88 — deliberately under the classic monster battler's ±50% because our wheel
already swings 1.5/0.75 and STAB adds 1.15 on top. The neutral basic is
weather-proof, the newest setter overwrites, and the standing weather drives
the HUD chip *and* the arena's visual climate — the system built in round 39
finally has a mechanic behind it.

**Protect**: a full block of the round in the guard priority bracket, priced
like control. Chaining fails outright (a `protectSpent` marker), and last
round's block is cleared at the top of the next — a protect that outlived its
round would keep blocking through the very round its re-cast was denied.

**Balance.** Handing everyone a utility turn re-weighted the elements (Earth
fell to 40.7%, Wind rose to 56.2%), so ELEMENT_DAMAGE_MULT was re-centred
(Fire 1.11→1.07, Wind 1.11→1.04, Earth 0.84→0.95). Exempting the four
override kits also measured as a straight power bump — Armored Polar Bear and
Abyssal Oni Hound cleared the 85% hard band — so the rule is uniform, no
exceptions. Final: elements 48.5–51.5, roles 46.4–53.9, pace 8.8 rounds, 0%
unresolved, training relevance 91–98%, rarity ladder 87.5/82.5/85, CI ratchet
green.

**Regression fixed in the same round**: round 38's "living idle" (breaking the
idle loop with the rig's `idle_2` take every ~9s) visibly deformed models —
owner-reported on Forest Hawk. `idle_2` is not a universal alternate idle; on
several rigs it is a rear-up/wings-out pose authored for another context,
which is the same reason `combatClip` already refuses it for quadruped
casting. Removed. Species personality still comes from the procedural
hero-pose layer, which is rig-safe.

Bench: `?lineup=a,b,c,d,e` picks pool indices so any role — and therefore any
derived utility — is reachable.

**The authored kits, re-cut to the new rule.** The eight hand-authored
`SHOWDOWN_KIT_OVERRIDES` species pre-date the variety pass and were still
written as four techniques plus a signature — so the slice-to-three was
silently dropping their fourth, and several now duplicated the very utility
their role receives. Each is re-cut to three non-overlapping techniques:

| species | before | after | what changed |
|---|---|---|---|
| Abyssal Oni Hound | 85.2% | 51.9% | two heavy crushes → one crush, a plain hit and sustain |
| Worldstorm Dragon | 29.6% | 59.3% | its dropped 168-power stun restored; redundant mark retired |
| Stormgod Raijin | 37.0% | 59.3% | same repair, priced *below* the Dragon (its statline does more) |
| Tempest Pegasus | 63.2% | 51.7% | Death Mark retired (assassins derive a mark); Lacerate returns |
| Storm Wyvern | 62.1% | 64.4% | Arc Fang trimmed |
| Armored Polar Bear | 62.1% | 62.1% | list trimmed to three; numbers held |
| Storm Lion | 54.0% | 55.2% | list trimmed to three; numbers held |
| Storm Roc | 52.9% | 54.0% | list trimmed to three; numbers held |

Every override species now sits inside the 25–75% comfort band. Aggregates
after the surgery: elements 48.3–52.0, roles 46.5–53.8, pace 8.8 rounds, 0%
unresolved, CI ratchet green. The five remaining comfort outliers are all
LOW-side non-override species (Umbra Fox 19.5, Ironback Turtle and Bristle
Boar 21.8, Turtle Duck 22.2, Ember Mole 23.1), inside the 15–85 hard band and
within the outlier budget — the next kit-surgery candidates.

Analyzer gained `--focus "Name,Name"`: kit surgery needs the exact number for
the species being edited, not just the top and bottom ten.

## Round 46 — the structural audit: every kit, every kind, every effect (2026-08-14)

Owner: fix the outliers, then check the balance AND the moveset of every pet
so they're properly done like the reference games, make sure every move has a
real visual effect, and use Blender again.

**The audit tool** (`scripts/showdown-kit-audit.mjs`). The win-rate analyzer
says *whether* a species is off; it cannot say *why*, so every surgery so far
began with a manual autopsy. This does that autopsy for all 140 species at
once, flagging violations of design invariants both reference games hold:
a pet must be able to threaten damage on round one; a kit needs distinct
tools, not two of one; control costs real stamina; a kit must have three real
options; STAB must be reachable.

**First run: 123 of 140 species carried a structural fault.** Three systemic
faults, not 140 individual ones:

1. **`noLiveDamage` — 119 species.** Most catalog kits carry exactly one
   damaging technique, and `promoteHeavy` was promoting it to a *held*
   haymaker — so 85% of the roster opened every fight with nothing but the
   neutral jab. That was diagnosed once as "the Tempest Pegasus disease" and
   was never recognised as roster-wide. The haymaker is now only promoted
   when something else can still swing this round.
2. **`freeControl` — 51 species.** Techniques the catalog authored at power 0
   price at the 10-EN stamina floor: persistent disruption for the cost of a
   breath. This was the exact engine behind the four HIGH legendaries removed
   by hand in round 28 — it was still live on a third of the roster. Unpriced
   utility now takes `SHOWDOWN_UTILITY_POWER_FLOOR`.
3. **`dupKind` — 25 species.** The derived utility duplicating an authored
   kind. `derivedUtilityFor` now takes the authored kinds and falls through to
   the next family in its role.

After the three fixes: **0 of 140 species carry a structural flag.**

**Outliers, and what they really were.** With the systemic fixes the five
low outliers lifted on their own (Umbra Fox 19.5→32.2, Bristle Boar
21.8→37.4, Ironback Turtle 21.8→34.7, Turtle Duck 22.2, Ember Mole 23.1→25.2)
and violations fell 5 → 1. The remainder needed real diagnosis:

- **Eclipse Kitsune 14.8%** — the only mythic the catalog never gave an
  authored kit: one 92-power attack behind three setup slots. Given a proper
  mythic kit… which made it **worse (3.7%)**, because the second blade was a
  `wound` — a PHYSICAL kind on a special attacker (spAtk 80 vs atk 69), so it
  rolled the wrong stat at a 0.82 multiplier. Both blades made `damage`:
  **33.3%**. Kind chooses class; class chooses the stat.
- That autopsy also exposed a roster-wide trap: **cost scales with power
  while the stamina pool scales with BULK**, so a glass caster can be handed
  a technique it can never afford (Kitsune: pool 66, haymaker 78 — every cast
  an overdraft into HP chip and a winded round). `SHOWDOWN_COST_MAX` assumed
  the smallest pool was 88, which the pool-scale pass made stale. Nothing may
  now cost more than `SHOWDOWN_COST_POOL_FRACTION` of a full pool.
- **Turtle Duck 22.2%** — a mythic with legendary stats *and* a weaker kit
  than the legendary it mirrors (132 power against Storm Roc's 149). Authored
  from its own catalog list, whose tempest crush was never being fielded:
  **44.4%**.

**Final: ZERO band violations** — the best the mode has measured. Elements
48.5–52.6, roles 46.6–53.8, pace 7.8 rounds, 0% unresolved, ratchet green.

**Visual coverage.** Censused every kind that appears in any sealed kit (23)
against the accent table: `burn` and `freeze` had none. Burn sheds embers
(drip, fire-tinted), freeze encases (dome). Every kind in the game now has an
accent.

**Blender, second pass**: the KO detonation (`fx/burst/`, 27 frames, 82 KB) —
a Mantaflow fire-smoke burst, fuel keyframed off after 8 frames so it blooms
and dies instead of chimneying. Two lessons cost real time: EEVEE's default
volumetric tile size averages a dense fireball into a pale smudge (tile 2 +
128 samples fixed it), and Blackbody Intensity renders nothing without the
**Temperature** input (~3400K). Wired under the KO flash — and `spawnFlipbook`
gained `normalBlend`, because additive erases a smoke body (round 42's lesson,
re-learned on a different layer).

## THE LIST (owner + Claude, 2026-08-12) — where the mode stands

### Shipped and verified
- Server-only turn engine, full the reference model ruleset: shared stamina + overdraft,
  Rest (stamina only), Hold, priority×speed order, 2v2 bench/switch, traits +
  gear (AI wears them by tier), phys/special split, per-move elements + STAB
  (neutral basic), synergy-as-technique-property, two-condition rule with
  interactions, 25-round judge over round-14 attrition, deterministic damage.
- Coherence, measured: training foci 81.7–96.7% vs untrained twin (real-AI
  driver); elements 48.6–51.2 aggregate with 93% advantaged-matchup wins;
  roles 47.9–52.8; rarity ladder 90/87.5%; pace 7.5; species hard band holds.
- Presentation: the reference model command grid + reference plate skin, pulled-back board,
  full backdrop ring + sky cap, bench off-stage with gallop-in staging, layered
  impacts (flash → burst → heavy shell), elemental set-pieces (tsunami /
  tornado / fire wash / eruption / storm bolts — smooth-filtered, reduced-
  motion-aware, verified live via in-page canvas capture), own battle theme,
  camera director, modal a11y shell, refresh-resume, practice/no-pay seal,
  45s PvP clock scaffold. Review tooling: /showdownpreview.html?heavy&slowfx.

### Next up (agreed direction, no blockers)
- Set-piece polish round against real play: per-element scale/height/speed
  tuning from owner screenshots; melee streaks on elemental contact kinds.
- ~~Stage dressing: crowd + epic move art~~ DONE 2026-08-13 (round 34): five
  arena backdrops with painted-in crowds, ten epic hero sprites, floor
  takeovers, one-impact staging. Remaining polish: watch real play for
  overlap pileups when two supers land back-to-back at 1× speed.
- ~~Per-species kit tuning~~ DONE 2026-08-12: SHOWDOWN_KIT_OVERRIDES for the
  five legendary outliers (the HIGH four ran bulk + a 10-EN power-0 slow at
  the cost floor; Tempest Pegasus had no live damage in round one). Measured
  17-84% → ONE species at 75.9 (Armored Polar Bear — raw budget, kit is
  honest); comfort ratchet tightened 14 → 8.
- ~~Signature cinematics per element~~ DONE 2026-08-12: SUPER_SET_PIECES —
  fire columns + ground catch, double tsunami + breaking pillar, the big
  tornado, marching eruptions, walking bolt barrage. Review bench flags:
  ?meter (full signature meter + holds satisfied) alongside ?heavy and
  ?slowfx.

### Blocked on a design decision
- Live/ghost PvP: the engine, timer and reward seal are ready; needs the
  matchmaking surface (ghost-team async is the low-infra start). Pick/Ban is
  DROPPED by owner ruling.
- Reward-eligible callers (Hollow Gate, sector ambush, war modes) migrating
  onto this engine — activates the sealed payout + consumable spend paths.

### Standing rules (do not relitigate)
- NO turn-order prediction in the HUD or on the wire (owner, 2026-08-12): who
  acts first is learned by WATCHING a round — the tempo read is part of the
  game and is what speed training buys. The EST. ORDER strip and the
  `nextOrder` wire field are removed; a test pins the field's absence.
- Practice (hand-picked AI) pays nothing and moves no counters.
- No catalog/storage changes for Showdown mechanics — derive at seal.
- The 25-round judge is BACK by owner ruling (supersedes round 18's no-limit).
- Swift Strike stays Neutral; kit moves carry the pet's element.
- Legacy coliseum sims stay until their cross-system consumers migrate.

## Older follow-ups

- Ghost-team async PvP (snapshot real rosters as opponents, ladder placement).
- The classic monster-battler skin pass on the new reference-shaped HUD: angled
  full-bleed name plates (portrait crest, big HP numerals), round FIGHT-style
  action medallions, crowd-and-lightrig stage dressing.
- Deeper the reference model parity, each item needing an owner call because it moves
  balance or data: partner SYNERGY as a first-class technique property (a
  synergy banner exists; the bonus today is flat), the two-status limit with
  status interactions, STAB, and a physical/special split (that last one
  re-prices the entire catalog and every table — a foundational rework, not a
  patch). The reference model's 25-turn cap conflicts with the standing no-round-limit
  ruling and is NOT planned; attrition remains the closer.
- When the first world-initiated (reward-eligible) mode lands on this engine:
  wire `showdownConsumableSpends` into its start path under the save lock, set
  its sessions `rewardEligible: true`, surface the reclaimed reward on the
  finished-session resume path (today it adopts silently because the amount is
  always zero), and update the guide's "practice pays nothing" callout.
- A balance guard for the AI tier ladder: the CI ratchet sims catalog templates
  directly and never calls `buildShowdownAiTeam`, so it is structurally blind
  to the warrior/champion trait+gear outfits. A player-team-vs-AI-team sweep
  per tier would pin the intended difficulty spacing.
- Activity-spine `resume` card for a live Showdown session (the spine already
  offers "return to" cards for Hollow Gate and tower runs).
- Reserve balance levers from the research pass, deliberately unshipped:
  attack-then-switch pivot moves, entry-hazard analogues, priority-bracket moves,
  trick-room analogues for slow archetypes.
- Kit-level (kind-value) tuning for the species still outside the comfort band.
  Re-measured 2026-08-11 against the shipped tables: the CI ratchet slice
  (`scripts/showdown-balance.test.ts` — 1 seed, all four rarities, 2,930 games)
  leaves **8 of 140** species outside 25–75%, against its budget of 14, and
  **none** outside the 15–85% hard band; the 3-seed analyzer sweep (8,790 games)
  narrows that to five — Storm Wyvern 82.8%, Storm Roc 78.2%, Armored Polar Bear
  75.9%, Eclipse Kitsune 22.2%, Umbra Fox 20.7%. The "~25 of 140" this item used
  to claim predates the round-19 and round-21 re-fits. The analyzer's kind-carrier
  readout cannot localize the rest of the work: `absorb` has exactly ONE carrier
  in the catalog and `push` five, so a low number against a kind there is one
  species wearing that kind's name, not a kind that is mispriced.
- Per-pet mastery/bond progression and seasonal track.
- Migrating Hollow Gate / clan war / sector war / ladder onto the turn engine,
  then deleting the legacy sim stack (~45k lines client+server).

## Partner bonds (2026-10-26)

Live 2v2 and 3v3 fights now reward building pairs, not just strong pets.
Sessions created from 2026-10-26 by a live entry carry `partnerRules`.
That covers the Coliseum, Pet Arena, First Pact, Hollow Gate, wanderers and
encounters. Three role bonds apply only while both partners are alive and
fielded:

| Bond | Pair | Effect |
| --- | --- | --- |
| Sanctuary | Sage + Defender | The Sage's heal and own shield are 15% stronger. |
| Hunt | Tracker + Assassin | The Assassin cashes a Mark for x1.35 instead of x1.25. |
| Bulwark | Defender + Assassin | While the Defender guards, the Assassin takes 10% less from direct techniques. |

The existing element synergy (x1.1 when a fielded ally has the element your
technique beats) is unchanged. Under partner rules the AI now values it, and
it values Sanctuary when choosing heals and shields.

**Replays are untouched.** Sessions without the flag resolve exactly as
before. That covers every stored-input war, sector, clan and PvP duel, and
every legacy-v2 fight, so their re-derived logs stay byte-identical. The
`replay-compat` digests still pass.

**Balance.** The full `scripts/showdown-balance.mjs --format 2v2` sweep
(3 seeds) was run before and after:

| Role | Before | After |
| --- | --- | --- |
| defender | 58.8% | 59.4% |
| tracker | 43.9% | 44.4% |
| assassin | 39.7% | 39.2% |
| sage | 57.2% | 56.6% |

- Every element moved by 0.7 points or less.
- The assassin's 39.7% already sat outside the analyzer's 40–60 band before
  this change; the bonds do not cause it.
- The CI ratchet (`scripts/showdown-balance.test.ts`) now runs the live
  shape, with `partnerRules` on. It passes 1v1, 2v2 and 3v3.
- The sweep's shared, rotating companions only rarely form the Tracker +
  Assassin pair. So it cannot measure what a team built around a pair gains.
