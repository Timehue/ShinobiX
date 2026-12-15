# World character art checklist

[Rollout proposal](painted-character-rollout.md) · **Planning only**

Use the file stems under [world figures](../shinobij.client/public/world-figures/v1) to identify the 103 current appearances. A costume can be assigned to different jobs. Check [which costumes the game assigns](../shinobij.client/src/lib/npc-looks.ts) and carry the action from the character’s actual role. A courier assigned the merchant’s outfit should still carry a delivery and greet the recipient.

## Fourteen existing references

The two underground starters and twelve NPCs have artwork to build on. Compare each underground pose with the current world movement before drawing additional angles. Start the directional proof with the two starters and use the approved timing to review the rest.

| Group | Appearance IDs | Review |
| --- | --- | --- |
| Players | `starter-one`, `starter-two` | Stand, walk, run, brake and reverse. Keep a mask and tied hair consistent through the rear views. |
| Vault defenders | `ashenleaf-defender`, `frostfang-defender`, `moonshadow-defender`, `stormveil-defender` | Read the approach from either side. Check alert and challenge stances and any roaming duties elsewhere in the world. |
| Underground travelers and patrols | `underground-bandit`, `underground-medic`, `underground-night-ninja`, `underground-patrol`, `underground-wayfarer` | Check recognition at conversation distance, a tight turn and a second traveler passing in front. |
| Other encounters | `bell-wraith`, `hollow-hound`, `hollow-warden` | Review drifting, animal footing and human weight transfer separately. |

## Nine batches for the movement review

These 89 appearances have no matching underground sheet by file identity. The pilot merchant and patrol count toward batch one. Inspect the current eight directions, walking cadence and foot contact. Keep usable motion and record the exact poses that need work. A district can be enabled when every appearance it can assign is ready, including substitutes.

### 1. Roads and shops · 10

`merchant`, `patrol`, `medic`, `courier`, `sage`, `pilgrim`, `tracker`, `gambler`, `angler`, `rival-miner`

Start with the patrol and merchant from the proof. Try a short delivery, an interrupted greeting, a stop at a counter, and a guard returning to the road. Make the approach, hold and departure readable from both sides.

### 2. Road encounters · 10

`world-bandit`, `ambush-bandit-2`, `ambush-bandit-3`, `nightblade`, `bounty-hunter`, `bandit-captain-goro`, `bandit-warlord`, `nemesis`, `scarred-nemesis`, `hunter-shirakawa`

Keep paired ambush figures distinct when they overlap. Watch the same pursuer lose sight of a target, turn, and resume a route. Give the two versions of the nemesis a recognizable shared gait.

### 3. Coast · 10

`coast-banner-scout`, `coast-banner-sentry`, `coast-nameless-exile`, `coast-nameless-scribe`, `coast-sovereign-artificer`, `coast-sovereign-smith`, `coast-veil-gambler`, `coast-veil-smuggler`, `coast-wild-beastkeeper`, `coast-wild-tracker`

Review the five pairs together. Check a sentry’s scans and a scout’s quick turns. Keep hands and tools aligned during the smith’s work and keep the tracker distinct from the beastkeeper at low zoom.

### 4. Named travelers and guides · 10

`blade-keeper-hana`, `duel-broker-kesshi`, `iron-pilgrim-daigo`, `lantern-warden-mei`, `mapless-ojii`, `storm-caller-ryn`, `veil-mother-suzu`, `wandering-sage`, `pet-mentor-tomoe`, `chronicle-scribe`

Compare each face, posture and prop with the character’s own portrait. Rehearse a short conversation, a return to rest and a turn away. Give the scribe and mentor different hand work.

### 5. Captains, elders and named cast · 10

`captain-yura`, `elder-mori`, `elder-sova`, `elder-vanta`, `house-kuroban`, `kite-harrow`, `mira-volt`, `nyx`, `toma-reed`, `tsukika`

Vary the timing of a greeting and the distribution of weight in a pause. Check that three elders can be recognized in a crowd before their labels appear.

### 6. Special silhouettes and creatures · 9

`ashbound-cinder`, `ashbound-raider`, `ashbound-slag`, `kazan-ashbound`, `ember-fox`, `raiju-storm-hound`, `riftspawn`, `puppeteer-itoguchi`, `shade-master-iro`

Check the three Ashbound variants side by side. Use animal movement guides for quadrupeds. Review every limb through turns. Give the puppeteer enough room for hand gestures without covering adjacent actors.

### 7–9. Cinderhold · 30

Each name below takes the `cinderhold-` prefix. Group by the [resident roster](../shared/npc-village-roster.ts) and verify the [portrait binding](../shared/cinderhold-world-models.json) on each turn. Show the same resident under daylight and at night. Check each person at a stop, on the move, and beside a second character with a similar silhouette.

| Batch | Aggressive | Guardian | Medic | Trickster |
| --- | --- | --- | --- | --- |
| 7 | `kuroto`, `kat`, `roy`, `mizuki` | `renji`, `nyra`, `sly` | `raku` | `virath`, `nozomi` |
| 8 | `kaien`, `tavi`, `alisia` | `kairo`, `hayate` | `seiran`, `sayo` | `akari`, `suiren`, `kohaku` |
| 9 | `veyl`, `jiro` | `riven`, `daigo` | `ayame`, `vesper`, `isamu` | `shion`, `reika`, `lumen` |

Give a guardian a grounded pause and a deliberate turn toward the road. A medic leans in to check a traveler. A trickster glances sideways before the shoulders follow. An aggressive fighter shifts forward a fraction sooner. Vary these cues for the individual. They should never announce a fight that the game has not started.

## Check each release

- Record the appearance ID, revision, job, locations, body type, distinguishing features, required motions and approved views. Check both a preferred appearance and an assigned substitute in a crowded room.
- Reject yellow grading, luminous gold edges and halos on all models. Inspect the alpha boundary on dark and light floors. Verify that warm lamps stay in the room as the actor moves past them.
- Walk a full turn in both directions. Check front and rear contacts, shadow position, hair length, clothing seams, body size and left or right markings. Watch an interaction begin and end without a pose pop.
- Record the test route, browser, device, first display time, compressed and decoded bytes, and the previous working version. Check the same route from a second client. Block one page and verify the player can still select and interact with the character.
- Reconcile the list with the shipping registry and actual map placements before each batch. Add new appearances that have arrived since this inventory. Keep account creations separate. The additional 51 underground entries include room objects and bosses with no matching world file.
