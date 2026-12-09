# Player finish: new player models drawn to the painted NPC standard

Owner, 2026-11-30: "work on the model maker so the players can design better avatars as well."
The painted NPC roster was approved on 2026-11-29 after targeted fixes (arm refits, sharper
starters, Elder Mori's walk and run). This release carries those lessons into the Make Model
pipeline for **new** player models. Published models are not re-rendered and keep their art, and
their 1080 packages keep working. New models are delivered at 1.5x (`mapWidth` 1620) with a 1080
tier, so this worker deploys only after the NPC branch's client is on main (see "Deploy order").

## The pipeline, from the player's inputs to sprite pages

| Stage | Where | What happens |
|---|---|---|
| Portrait check | `api/avatar-model/read.ts` → Modal `read_portrait` (`upright_animal.py`, intake bundle) | Admits one illustrated, upright, two-legged character and picks a template (male coat, female coat, masked collar, stocky). |
| Paint | `_dispatch.ts` stage `paint` → `paint_costume` (`paint_portrait.py`, `paint_admitted_costume.py`) | One gpt-image edit paints the 8-direction costume sheet (1536×960) on the template guide. The rig registers it into 40 cutout parts (`register_painted_kit.py`, intake bundle), with limb repair, likeness and palette checks, then a painted combat sprite. The result is the private *fitted master*. |
| Render A/B/C | stage `A`/`B`/`C` → `render_style` → `paint_sprite_style.py` → `make_masked_avatar.bake_style` (movement bundle) | `render_fitted_roster.py` reads the parts (`read_parts`), draws the upper body in 2D (`continuous_arm_depth`) and the legs in Blender, for idle, walk (64 poses), run (36), starts, stops and gait changes, in 8 directions. `render_upload_pivots.py` adds planted turns. The style is packed and audited (turn registration, brake pages). |
| Finish | stage `finish` → `finish_styles` → `finish_sprite.py` | Combines the three styles, then `avatar_worker/motion_encoder.py` encodes every page as H.264 (colour over alpha) for the browser and adds the combat sprite. |
| Recognize, publish | stages `recognize`, `publish` | A blind likeness check, then the files are published under `sector-models/players/<assetId>/`. |

The client (`SectorModelFigure`) plays the walk and run clips at 6× and 3.75× their 31/120 px/s
authoring speed for the player's 186/450 px/s.

## Where player models fell short (2026-11-30 comparison)

These were measured on two real player paintings, Nero and Hazelnyan, rendered locally with
today's worker and set beside the approved roster at the same scale.

1. **Soft and grey at game size.** The painted parts match the NPCs' resolution, and Nero's are
   sharper than Kairo's (Laplacian 13.7 against 7.7). Most of the loss comes at delivery: CRF 24
   H.264 with half-resolution colour on a ~73 px figure. Lossless frames are clearly crisper. The NPCs
   ship at CRF 20, and also at 1.5× resolution (`mapWidth` 1620), which only the NPC branch's
   client can show.
2. **Short arms.** Every player arm is painted into the template's sleeve cutout (228 px against
   269 for a revised NPC), so hands stop at the waist.
3. **Splayed arms on bulky costumes.** The template pose hangs each hand about a quarter of an arm
   length outside its shoulder. On puffy sleeves (Hazelnyan) that reads as an A-pose, the same
   fault fixed on Vesper, the Underground Bandit and Kesshi.
4. **Flat value at sprite size.** Low-contrast costumes (dark plum on black) lose their folds and
   trims; the starters were fixed by re-blocking light and shade.
5. **Backward knees when changing from walk to run.** Each walk-to-run change (`change-walk-16` and
   `change-walk-48`) has three frames where one knee folds the wrong way, by up to 34.5°. This is the
   same fault Elder Mori's pass fixed. It is identical on every player model checked (Nero,
   Hazelnyan, Rill), because the plan comes from the shared rig, not the painting.
6. **A run arm that reads as a straight bar.** In the athletic (A) and guard (B) runs the leading
   forearm stays level at the waist. On a puffy sleeve the elbow hides inside the cuff, so the arm
   reads as one bar reaching forward, not the owner's "compact opposing pump ... hands near the
   chest". The NPCs share this exact arm drive (`paired_shoulder_drive.py` is byte-identical on the
   NPC branch), but their slimmer sleeves show the bend. Measured on decoded frames, the player fist
   does not reach further than the NPCs' (0.22 of height against 0.25); it only reads straighter.
7. **Otherwise the motion is already close.** Arms already swing against the legs (walk correlation
   −0.96, run −0.79 to −0.86). Starts and stops have no backward knees.

## What this release changes (movement bundle only)

- `player_finish.py` (new) and small edits in `movement.patch`:
  - **Arm reach** (`ARM_REACH` 1.08): both arm segments lengthen 8% from a fixed shoulder, which
    is within the roster's 8.5–9.5% refits and the owner's ~10% limit.
  - **Arm hang**: the bandit/Kesshi refit's inward pull (hand furthest, more when hanging), applied
    **only past a visible gap** to the painted torso or coat (`KEEP_GAP`). It is measured per
    painting, so a bulky sleeve comes in and an arm already beside the body stays put. No arm
    is drawn into the body, and a bent running arm keeps its pump.
  - **Natural arm hang** (`hung_chain`, 2026-12-06; owner: "the arms still look weird"). The
    template's rest pose splays the upper arm about 30° and kinks the elbow 25° back in, so from the
    front the elbows jut and the forearm sits on the hip. From the side the elbow is bent 30–40°
    forward, so the hand is held up at the belt (Alle: fingertips at 47% of height, above the hip at
    55%). Pushing the hand out to a gap was tried first and rejected, because the kink stayed. A
    hanging arm is now re-hung to figure-drawing angles. From the front, the upper arm is 8° out and
    the forearm 18° out (the elbow's 5–15° carrying angle opens the gap at the forearm and hand).
    From the side, the upper arm is 3° back and the forearm 10° forward. Three-quarter views blend
    the two. Each arm's rest angles are measured once per view and camera tilt (`measure_rest`, one
    rest render per view before the first real one). Every pose then gets that rest error added,
    weighted by how straight down the arm hangs, so walk and run keep their swing and a bent running
    arm keeps its pump. The reach is unchanged, and chibi builds are untouched. The re-hung movement
    bundle renders Alle's standing pose pixel-identical to the in-game preview the owner approved
    (PC and phone, 2026-12-06). Rill's raccoon over a wide fur coat looks the same or slightly
    lower-handed.
  - **Crisp paint**: the generic part of the starter repaint (value re-block plus a dark/light
    band along painted edges, at 2× then back), on every fitted part. Size and alpha are unchanged,
    so the rig, sockets and fit receipt are unchanged too.
  - **Forward knees** (`forward_transition_knees`, Mori's fix): each planned start, stop and gait
    change key with a backward knee has that knee mirrored across the hip–ankle line. The hip,
    foot and segment lengths are kept, and every forward or straight knee is left exactly as it
    was. On Nero's plans exactly the six bad knees move. This applies to every template.
  - **Running pump** (`lead_fold`, in `paired_shoulder_drive.py`): as an arm comes forward its
    forearm folds up toward the chest, by up to 34°, the run value of the NPC arm study
    (`npc_arm_anatomy_pilot.motion_pose`). The fold eases in from nothing on the back swing, so
    it is continuous and every start, stop, gait change and turn, which all sample this one
    function, still joins exactly. It never raises the forearm past the ninja run's (C) own lead
    (147°), and the ninja run is left as it was. As the forearm folds its inward angle eases out
    (`lead_lateral`), so a raised fist stays on its own side of the chest. Measured on the
    installed release: the elbow's largest flex goes from 91° to 125° (A) and 103° to 128° (B).
    The arms still swing against the legs (−0.76 to −0.78), and style C is identical. The legs
    are unchanged: the Blender lower-body pass reads only the thigh, knee and foot joints.
  - **CRF 20 pages** (`motion_encoder.py`): a 1.5x model and its 1x tier use the NPCs' compact
    setting (CRF 20, one keyframe per page, preset slower). A page over 160 KiB is re-encoded at
    CRF 24, and one still over 384 KiB at CRF 28, so a page degrades rather than fails the 512 KiB
    limit. At 1.5x, Nero's style A is 5.9 MB with the largest page at 146 KB, and none hit a
    fallback (plain CRF 20 would put 8 pages over the first line). A 1080 archive is encoded with
    the original settings, byte for byte (`test_a_1080_page_is_encoded_exactly_as_before`).
  - **Pages that fit the browser's decode budget** (`page_parts`): a page that would decode past a
    fifth of the 32 MiB limit is split between clips into `-part2`, `-part3` and so on, the way
    Elder Mori's pass grouped NPC stops. At 1.5x each direction's grouped run stops (326 frames)
    reached 8.2 MiB on Nero and 10.4 MiB on the stocky dinosaur, only about 3x headroom. The
    stop-page audit counts a split page once. Pages that fit keep their exact name and layout.
- **1.5x resolution** (owner, 2026-11-30: "yes we are doing the 1.5x"). New player models render on a
  1620-pixel map like the painted NPCs (`MAP_WIDTH`). The renderer and the planted turns draw every
  sprite at 1.5x, and speeds, stride travel, drift and stop corrections are in those delivered pixels.
  At delivery, `player_tiers.py` adds a 1080 tier (`styles1x`) for low-memory and Save-Data phones. It
  is made from the same cells with the NPC roster's exact 2/3 transform, in the NPC branch's manifest
  format. `browser_motion.py` accepts that format, and `recognition_lineup.py` compares the 1x tier,
  as on the NPC branch. A 1080 archive (any model rendered before this change) is delivered exactly as
  before.
- A stocky (chibi) build keeps its own arms and paint, so only the knee fix, the running pump, 1.5x and
  the encoding apply. NPCs are not rendered by this bundle.
- The intake bundle is unchanged. Only the movement pin moves: `3c5c0211…` (painted whole figures,
  the per-frame limb check, and planted turns that keep a refused facing's rig frames, 2026-12-09). Its
  rollback is `d6b023d7…` (worker v22, whose turns stop the render when one facing's figures were all
  refused), then `78da3df8…` (natural arm hang, 2026-12-06), `72224255…` and `d79f4cb1…`. Every one of these movement zips is kept in the
  durable bundle folders (`shinobix-avatar-bundles`).

### Not carried over from the Mori pass, and why

- **Doubled drawn poses.** Player walks already have 64 poses and runs 36. At the player's 6× and
  3.75× playback, a phone shows about 10 of them per cycle, so more poses would add render cost and
  bytes with no visible change.
- **Road stops** (`road_stops.py`) plan the settle for NPCs whose navigator owns the stop, and they
  refuse player gaits by design. Player starts, stops and gait changes already have their own
  planted clips (`upload_departures`, `upload_releases`, `upload_gait_changes`).
- **Arm counter-swing and the lowered swing foot.** The player rig already counter-swings, and
  changing the legs would invalidate the prewarmed lower-body surfaces (`warm_sprite_plans.py`),
  adding Modal time to every job.
- **The NPC branch's client.** Main's client still rejects any `mapWidth` other than 1080. The owner
  chose (2026-11-30) to wait for the NPC branch (`codex/npc-model-remake`), which brings 1620 and
  `styles1x` support, rather than port it here.

## Measured on the production path (Nero, 2026-11-30)

Styles A, B and C ran through `paint_sprite_style.py` on the installed release, and then through
`finish_sprite.py --from-styles`, as Modal runs them. All audits passed: 1,360 exact visible joins and
128 change joins per style. Assembly accepted all three styles, and the delivery (766 files, 28 MB, both tiers) passed
`browser_motion_objects`. The recognition lineup decodes the 1x tier at game size (about 73 px tall).

| What | 1080 | 1.5x | Limit |
|---|---|---|---|
| Style archive returned to the game server | ~47 MB | ~108 MB | none; downloaded and hashed once per style, one job at a time, in ~3 s of a 120 s window |
| Compositing one style (4 workers, Blender lower bodies reused) | 856 s | 1,099 s | render machine 6 h |
| Compositing peak memory | 1.45 GB | 1.50 GB | render machine 24 GiB |
| Finish on two cores | — | 728 s, ~1 GB | now 2 h, 8 GiB (was 30 min, 4 GiB: only 2.5x) |
| Largest delivered page | — | 128 KB | 512 KiB |
| Files per model, cleanup | ~384 | 766 | 8,192 per asset |

Cost: the extra compositing, packing and finish time adds roughly $0.10–0.20 to the $0.65–0.76 a job
costs on Modal today. That is an estimate from local timings, not a Modal bill. Each job still settles the
fixed $1 charge, and the real statement replaces it, so no job fails over this. A $30 month covers somewhat
fewer jobs.

## Rebuild and deploy

```sh
python player-finish/package_bundles.py <stocky-intake.zip> <stocky-movement.zip> <new-directory>
```

The command checks the base hashes and writes `player-finish-movement.zip`, the changed members
and a manifest matching `sprite-worker-painted-review.json`. A built copy is kept in the main
checkout under `.ci-evidence/avatar-model/player-finish-release/`, where
`scripts/deploy-avatar-worker.ps1` finds it by hash. Deploy only with the owner's go-ahead, and only
when `avatar-model:dispatch` is empty: the movement revision changes, so a job started on the old
worker cannot finish its other styles on the new one.

**Deploy order: the NPC branch's client must be live first.** A 1620 model is invisible to main's
current client, which refuses its manifest. When `codex/npc-model-remake` merges, `browser_motion.py`
will conflict. Keep the NPC branch's `player-walk`/`player-run` checks, but run them only when a facing
has those clips (`"player-walk" in clips or "player-run" in clips`), not for every 1620 facing. A player
model has no player-speed clips, so the unconditional check would refuse every new player model.
`tests/test_paint_player_tiers.py` fails if the merge gets this wrong.
