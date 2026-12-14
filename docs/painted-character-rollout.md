# Painted characters for Shinobi Journey

**Proposal for the world roster and Make Model.** The underground rooms are the visual reference. This plan does not change accounts, offer a new paid service, or authorize a deployment.

**Start with a playable test** of two starters, one patrol, one merchant and one original test portrait. Reserve the rest of the cast until those five read clearly while moving. The [art checklist](painted-character-roster.md) assigns all 103 shipped world appearances to review groups.

## What players should see

A player walking through a village has time to look around. Their shoulders turn, a loose sleeve lags behind the wrist, and the trailing heel lifts as the next foot takes weight. At a run, the torso leans, arms pump opposite the legs, and a hem or ponytail follows the turn. Stopping leaves the shinobi balanced over a planted foot. In a tense room the same character shifts into a ready stance. Their face, build, and clothing stay recognizable at normal map size.

Keep **eight directions** and a **separate walk**. Use one expressive run and one equipped appearance. Remove the sprint-style picker and the two-slot decision from the proposed experience. Keep movement speed, collision, resource costs, and encounter eligibility under the game's existing authority. Changing how a step looks must never change who can reach a tile.

**Lighting rule for every model.** Give players, NPCs, creatures and bosses neutral lighting and transparent edges. Reject a yellow wash, gold rim, bright fringe or aura that follows the body. Keep lamps and fire in the environment. Show focus, danger and allegiance through posture, labels and ground cues. Check idle, walk, run, turns, hover, focus, and combat on both light and dark backgrounds. Apply this rule to new art, creator previews and fallback figures.

## First playable proof

Use one short playable route with a dry courtyard, shallow water, stairs, a corner behind a gate, and a crowded shop. Include an approach from behind a patrol and a return through the same doorway. Test the same route on a desktop and a phone. Show the characters at gameplay size before inspecting any enlarged poses.

| Character | What must read in motion |
| --- | --- |
| Indigo starter | A masked face, a split coat, alternating arms, and clean transitions from walking to running and braking |
| Crimson starter | The same controls with clear separation between ponytail, shoulders, and trailing cloth |
| Village patrol | Scan the road, notice a nearby traveler, turn toward a real target, pursue, and return to the post |
| Merchant | Count stock or adjust a sleeve, look up on approach, face the customer through conversation, then resume work |
| One original test portrait | Keep the face covering, hair, body proportions, clothing seams, and a one-sided accessory consistent through a full turn |

Use a purpose-made test portrait for the first creator trial. Keep player portraits private. No live account, monthly allowance, billing change, or irreversible equip action belongs in the proof.

**Review point.** Approve or correct the walk, run, turn, resting stance, facing, and close interaction on those five examples before producing the rest. Check near and far views at 1440 × 900 and 390 × 844, with and without reduced motion. Record a short in-game route and inspect the foot contacts frame by frame.

## What exists today

The inventory counts appearances by file identity. Different characters can share an appearance. Story portraits, summons, pets, combat illustrations, and outfits generated for individual accounts have separate inventories.

| Local inventory | Count | Implication |
| --- | ---: | --- |
| World NPC appearances | 101 | Includes 30 Cinderhold residents |
| Player starters | 2 | Both have the shared idle, walking and running artwork |
| Matches between the world roster and the underground artwork | 14 | Twelve NPCs and the two starters already have a visual starting point |
| World NPCs without a matching underground strip | 89 | Review their current motion before commissioning any additional poses |
| Additional underground and Coast appearances | 84 | Includes bosses, encounters, and interactive objects outside the fixed world roster |

**Check what is already in motion first.** The world release updated 99 animation packages, covering 69 [named appearances](../shinobij.client/src/data/sector-models) and the 30 [Cinderhold residents](../shared/cinderhold-world-models.json). The two starters, Bell Wraith and Ember Fox kept their previous motion references. Count a package as reviewed only after seeing it at game scale. In a district, try a work gesture, a greeting and a return to walking before deciding which poses to redraw. Match the fitted character, its standing fallback, its underground strip and its dialogue portrait. A newer dialogue portrait can share an older fitting source.

The shared underground and Coast cast has 98 appearances across 135 motion strips, including two interactive objects. Its 652 registered poses use 6,283,514 bytes of WebP. The Coast adds 24 crew roles and nine champions. Its two starter walking strips also work with the existing underground actor renderer. Portraits, devices, order props and the stair tablet sheet have their own files.

All 103 world appearances still need a full eight-direction review. The underground projection uses up to two painted views with horizontal flips. A side view of a distinct character, or a crest worn on one side, requires its own drawing. Each NPC should only play motions that make sense for the role. A stationary stallholder needs convincing work and conversation poses. A four-legged creature needs its own contact pattern.

The current Make Model code already prepares guided paintings for eight facings and a single athletic run for new jobs. Its first pass requests a walk sheet and a standing/run sheet per facing, or 16 sheets before repairs. It can fall back to assembled poses independently in each direction. This creates a particular risk when a character looks painted from the front and changes style on a turn. Treat all directions as one release and check them together.

## Art and movement

1. **Draw the identity once.** Specify proportions, eye line, mask edge, shoulder width, hand size, footwear, hair, and the side of every asymmetric mark. Match the underground brushwork with a clean silhouette and neutral directional lighting. Keep gold on fabric, jewelry and armor where the design calls for it. Shadows and footprints stay on the ground.
2. **Build the eight views.** Draw north, northeast, east, southeast, south, southwest, west, and northwest. Register the hips and the ground contact independently. Do a slow turn with the actor standing on a marked stone. Fail the set if a hand swaps sides, hair changes length, or either foot or the head jumps between views.
3. **Animate by distance.** Start a fully mobile biped with four resting poses, eight walking poses, and eight running poses per direction. Two footsteps complete a running cycle. Guide each pose from real body mechanics, with opposing shoulders and hips, weight transfer, and toe-off. Adjust cadence for body size. Check acceleration, stops, reversals, and diagonal joins separately. Settle into a planted stance on a long network wait. A missing path or a resync must never carry a player through a wall.
4. **Give the role a purpose.** Tie a glance, greeting, warning, pursuit, attack preparation, or retreat to a real interaction. A medic offers a hand, a scribe rolls a scroll, and a guard watches a doorway. Keep timing varied and quiet between actions. The player should be able to read danger before reading a nameplate.
5. **Test in the scene.** Inspect both backgrounds and silhouettes at the intended size. Keep faces, hair tips, and nameplates clear of walls and other characters. Wet steps leave short ripples. Dry steps disturb dust only on contact. Turning, reduced motion, and low graphics settings preserve the same accessible cues and selectable area.

## Rebuild Make Model around one look

1. **Start with the saved portrait.** Show what the crop includes. Identify the face, build, hairstyle, costume, colors, and signature details. Let the player correct a bad crop or mismatched detail before starting a render. Show any real cost and allowance rule before commitment.
2. **Check one design before animating it.** Use a front, side, and rear turnaround as the identity reference. Keep tall, broad, compact, masked, and dressed animal characters recognizable. Pick a body-specific movement guide, with a separate path for non-human anatomy.
3. **Produce the poses.** Feed the accepted design and pose guides into whole-figure painting. Check the eight views as a group for identity drift, extra limbs, broken sleeves, altered markings, ground registration, blank frames, repeated strides, and missing angles. Repair a failed group within the job allowance. Retain the previous equipped look if a new package cannot pass.
4. **Preview at game scale.** Give the player direction controls plus Stand, Walk, and Run on a real patch of terrain. Offer a close inspection and a reduced-motion frame stepper. Keep the preview independent of movement, combat, and purchase requests.
5. **Equip deliberately.** Publish one complete version after approval. A failed render, rejection, double tap, lost connection, or old reply cannot equip a partial model, consume an extra allowance, or displace the current one. Keep historical model references recoverable during conversion. For a player with two earlier creations, start from whichever one is equipped. With no equipped creation, show their starter. Preserve both earlier references until the player has reviewed the new look and the recovery process has been tested. Preserve existing ownership, reporting, moderation, removal, and refund checks.

## Bring the art into the game

- Match the local player and other travelers in the sector view, continuous world, starting journey, cooperative rooms and underground maps. Keep a common definition of a facing, foot contact and motion phase. Use that same definition in the creator preview.
- Support older clients during rollout. Read their existing walk or run signal and show the new run for any earlier sprint style. Keep the saved choice recoverable. Simulate a late step, an invalid route and a reconnect with one old and one new client.
- Bind gestures to the current job and interaction. The game can choose a substitute costume when two residents would otherwise look identical. Check a crowded area with both the first choice and an alternate. A costume swap must leave the NPC’s name, quest, interaction and fight unchanged.
- Review portrait-only conversations and combat art for continuity with the field character. Inventory their separate images before estimating redraws. Never replace an expressive portrait with an enlarged movement frame.

## Rollout and workload

| Stage | Deliverable | Release check |
| --- | --- | --- |
| 1. Movement proof | The five examples above, one walk and one run across all directions | Approve the silhouettes, foot contacts, and turns on actual maps |
| 2. Creator trial | A complete portrait-to-preview job with isolated accounts | Measure accepted quality, repairs, elapsed time, storage, and real cost before proposing service limits |
| 3. First world district | Starters, merchants, medics, guards, and moving patrols | A crowded district remains responsive while pages load and when a page is missing |
| 4. Remaining roster | Convert by role and region, with individual review of named residents and creatures | Account for all 103 appearances, every map placement, the 30 residents, and shared appearances |
| 5. Controlled release | Enable by district, then for new creation jobs, then offer existing players a preview | Verify reconnects, revocation, ownership, moderation, charge recovery, and rollback before expanding |

**Planning estimate.** The 89 NPC appearances without matching underground strips fit into nine review batches of up to ten. Budget a separate pass for the 14 shared appearances. Keep any existing movement that passes the eight-direction review. Record the failed angles and transitions for each character. Use the first review batch to estimate repairs and redraws. Creator work and the service rollout have separate dependencies.

The proposed base for a fully mobile character has 160 pose cells before extra actions and transitions. The two underground starters use 388,618 bytes for 64 cells. At that measured density, 160 cells would use roughly 949 KiB per appearance and about 95 MiB across 103 full sets. Use that WebP estimate to plan storage. Each client only needs the visible cast and its current poses. Idle-only characters need fewer poses. Extra actions, higher-detail versions, and another delivery format change the estimate.

Decoded memory is a separate constraint. A 124 × 124 pose with four color channels occupies 61,504 bytes before browser overhead. A full 160-pose set would take about 9.4 MiB decoded. Loading every direction for an entire crowd is impractical on a phone.

Stream versioned motion pages by district, character, direction, and gait. Prioritize the local player and keep an immediately readable standing figure. Warm likely turns, share decoded pages between repeated appearances, cap memory, and release distant actors. Test cold load, slow connections, idle crowds, background tabs, and reduced motion on Chromium, Firefox, and WebKit. Target 60 frames per second on the supported desktop and at least 30 on lower-powered phones. Verify on physical hardware before declaring that target met.

For the creator trial, measure total rendering spend including rejected jobs and repairs, divided by the number of accepted packages. Report the median and slowest completion times, first-pass acceptance, repair count and storage per accepted character. Include at least one rejected preview and one retry after a lost response. A local simulation can verify job state and payment handling. Only a metered trial can establish production cost.

## Decisions before production

- After the playable proof, decide whether to lock the visual direction or revise specific poses.
- Before paid rendering, approve the test portrait set, provider spending cap, and allowed repair policy. Measure the creator's actual cost per accepted model before setting future limits.
- Before migration, approve how older creations remain recoverable and how an existing player opts into a new appearance. Keep destructive changes out of the conversion.
- Release requires a separate deployment decision. Retain the preceding appearance package and job implementation until active creations have finished and rollback has been tested.

## Local references

- [Appearance batches and individual review checklist](painted-character-roster.md)
- [Underground controls and test routes](underground-expeditions.md)
- [Original underground artwork](../shinobij.client/art-source/underground-actors.json), [Hollow Gate depths](../shinobij.client/art-source/hollow-depths.json), [elemental Wardens](../shinobij.client/art-source/relic-wardens.json), [Rift sentries](../shinobij.client/art-source/rift-sentries.json) and [war orders](../shinobij.client/art-source/war-orders.json)
- [Character lighting and Anbu palettes](../shinobij.client/scripts/figure-art.mjs) and [offline lighting checks](../scripts/figure-lighting.test.mjs). Use the shared lighting direction when adding a figure generator. Keep colored trim in the design and check the outer contour at play size.
- [World appearance registry](../shinobij.client/scripts/sector-model-pins.ts) and [resident bindings](../shared/cinderhold-world-models.json)
- [Model job admission](../api/avatar-model/_admission.ts), [whole-figure painting](../workers/avatar-model/whole_figures.py), and [pose selection](../workers/avatar-model/player-finish/whole_figure.py)
