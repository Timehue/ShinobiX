---
type: system-design
project: Shinobi Journey
domain: World map
feature: NPC homes, routes and faction bosses
status: implemented-in-worktree
canonical: false
owner: Game Design
validation: code-runtime-and-browser-tests
last_reviewed: 2026-12-12
---

# Where to find people in Shinobi Journey

Tomoe trains Kuro in Blossom Grove. Ren, the tea seller at Heartwood Shrine, points the way. On the Coast, Urabe tends the net rack by the slip while Kanetsu inspects fittings at Forge Hall. Players can give each other directions because the game resolves each person's post before deciding who fits on screen.

**Find people** on the home atlas or in Sector Info lists current contacts and their sectors. Select a distant person to use normal travel. On either screen, **Talk here** opens a local topic directly, including when a crowded board has no room for the speaker. On the Coast, **Walk here** follows the path to the counter or the current work step. **Travel and walk** finishes the same approach after server-confirmed travel to another sector. The Coast map lists the keepers, faction bosses and unfinished jobs in open regions, with active quest destinations by stage. See [quest and mission access](#quest-and-mission-access) for the stops that must remain available.

## Ashen Leaf Gates

| Person | Appearance | Duty |
|---|---|---|
| Scout Riku | `ashenleaf-defender` | Watches the forest approach in a dark cloak. |
| Pathfinder Aya | `coast-wild-tracker` | Checks the outward path in green. |

The pair meets at the eastern bend on tiles 106 and 107, clear of the courier and the maple. They practice on 118 and 119. Their [crew roles](../../shared/sector-life-routines.ts) still govern conversation, weather and work. A [separate appearance list](../../shinobij.client/src/lib/npc-looks.ts) distinguishes the partners here and at North Docks (2), Crystal Plaza (24), Shrinefall Shelf (31), North Gate Plaza (46) and Grand Esplanade (50).

### Distinct appearances

A visible field or room reserves each NPC's preferred look before assigning alternatives. Story contacts and faction heads have priority over visitors. A conflict uses a related outfit from the existing wardrobe. The outfit has no effect on actions, payouts or player gear. When two available road challenges use the same beast art, the second challenge remains in Sector Info.

### Movement at a post

[Road crews](../../shared/sector-life-routines.ts) make their existing rounds, [wanderers](../../shinobij.client/src/lib/wanderer-loiter.ts) have short walks and [Coast workers](../../shinobij.client/src/screens/world-map/coast-posts.ts) step onto a reserved neighboring tile when space permits. A worker stays close to the counter, job or trail. Standing models [look to either side](../../shinobij.client/src/lib/npc-rest.ts) about every five to seven and a half seconds with individual timing. Seated and fallback art shifts subtly in place. Reduced motion suppresses the extra ambient movement. Combat and hidden scenes suspend unnecessary drawing.

## Start with Tamer Tomoe

Tomoe and Kuro train in **Blossom Grove, sector 11**. Walk from Ashen Leaf Gates via Heartwood Shrine (9 → 15 → 11). Kuro is the ember-ocelot in the [pet guide](../../shinobij.client/src/lib/pet-tutorial.ts). His second tail appeared through Bondwake and carries no stat bonus. Clicking him opens Tomoe's conversation.

| Player state | At the grove | Everywhere else |
|---|---|---|
| Academy in progress | Keep onboarding clear of lesson prompts. | No lesson notice. |
| First eligible lesson | One Tomoe with Kuro. Choose Study with Tomoe or use the field lesson notice. | Pets offers **Find Tomoe · Blossom Grove (11)** and the lesson guide. |
| Leaves, dismisses or logs back in | She waits at the same patch. | The route stays in Pets. No repeated banner, actor or floating quest icon on other boards. |
| The Colosseum Gauntlet is available, underway or ready | One conversation offers the eligible lesson and the appropriate quest action independently. A ready hand-in takes precedence. | Use the journal to track and complete the quest without a required trip back. |
| Lessons complete | Tomoe still trains Kuro. Offer review and any valid quest action. Remove the lesson marker. | No reminder until something new unlocks. |

The lesson called `gauntlet` and the quest `qb-gauntlet` stay separate. Studying never credits a battle. Keep the current eligibility, rewarded-win rules and progress for each. A player who has already started a quest keeps all existing controls.

A player who chooses **Find Tomoe** from the Coast gets directions to an open dock. At the boat, choose to continue from Western Piers to the grove or land at the piers and stop. Clearing the route leaves the character on the Coast.

## One person, one place

The [contact list](../../shinobij.client/src/lib/world-contacts.ts) applies player progress, appointments and cooldowns to the [post list](../../shinobij.client/src/lib/world-posts.ts). Multiple topics for Kite or the Sage share one body. Each topic retains its original action and eligibility. A courier delivery, tracker trail or imminent threat can take a visible slot before an ordinary conversation. Check **People here** in Sector Info for the full list.

An active road errand can be handed to a current road sage. Find people searches outward along connected roads. The **Errand Clerk at the Esplanade Record House (50)** can also take the errand, even during a shift with no available sage. The clerk only appears for an outstanding errand and cannot issue a new one. The server checks the character's location, active objective and claim before paying out.

### Home map contacts

The six epic givers meet players at these posts when their quest is available or held. Existing fight, choice, timer and claim controls remain available in the journal.

| Contact | Post | What brings them there |
|---|---|---|
| Tamer Tomoe · `qb-gauntlet` | 11 Blossom Grove | Trains Kuro and checks companions for the Colosseum. |
| The Defector · `qb-defector` | 35 Glacier Bridge, sheltered end | Waits with copied routes for a safe crossing during war. Retire the witness after the resolution. |
| Saji Two-Coins · `qb-debt` | 42 Fieldside Tea House, off the reserved match seats | Watches Chronicle games and needs help settling a debt. |
| Caravan-master Doteki · `qb-caravan` | 55 Waymarker Road, beside the road stop | Counts missing carts before the road enters Hollow Temple. |
| Sister Yuki · `qb-bell` | 57 Hollow Temple, entrance path | Listens for the missing alarm and sends the player after its clapper. |
| Old Hermit Roku · `qb-ashes` | 60 Obsidian Road Station | Takes reports of Ashbound activity from travelers coming off the ash road. |

**Ihara** issues the first deck at the Esplanade Record House (50) from level 17. The locked Chronicle screen gives directions. His offer ends after the grant. From there, the next road leads directly to Saji at 42.

**The Wandering Sage** introduces The Shuttered Boat at Western Piers (7), outside Funade's duty house. After acceptance, Funade handles the work. The lookout belongs at Reedmarsh Boardwalk (5) and Shiokaze at Upper Terraces (3) on their existing steps. If a Legacy appointment is live, honor its sector and offer the boat conversation there too. Direct the player to Funade afterward.

### Where other people belong

| Ground | Regular work | Reasons to visit or pass through |
|---|---|---|
| Stormveil Harbor 1–8 | Dockhand Ume checks cargo at 2. Fishers use working banks. Patrols watch the gate and cargo crossings. | Merchants move goods between the docks, Canal Heart and the piers on 2 → 8 → 7. |
| Ashen Leaf Deepwood 9–16 | Ren tends tea at 15. Trackers read prints near the grove. Shrine visitors come for the register. | A guide can walk 9 → 15 → 11 and point out Tomoe's path. |
| Moonshadow Wilds 17–25 | Traders gather at Crystal Plaza. Pilgrims visit Moonwell Shrine at 23. | A lookout watches Jade River Bridge at 18. Night activity follows the existing darkness window. |
| Frostfang Reach 26–33, 65 and Frost Border 34–35 | Quartermaster Ise checks stores at 31. Guides inspect the glacier shelves. | A relief crew can travel 65 → 31 → 26 → 35. Scouts report who crossed the border. |
| Midlands 36–45, 59–62 | Watcher Jun covers the gorge at 38. Mako keeps tea at 42. Hiro receives letters at 62. | Farmers and supply traders use 61 → 40 → 41 → 42. Medics work rest stops and the frontier station. |
| Castle City 46–51 | Chise records testimony, Rin organizes repairs and Ihara handles decks at separate spots in 50. | Officials enter by the plaza, couriers work the ring road and competitors head out to 42. |
| Festival 52–54, 63 | Keep Nao, Fumi and festival staff at their assigned houses. Vendors serve arriving crowds. | Use the playable approaches for meetings. Keep 54 free of required field encounters. |
| Hollow Road 55–57, 64 | Gen tends his existing stop. Pilgrims head to the shrine at 56. Wardens inspect the approaches. | Direct rift traffic through the watchers. Keep the descent at the accepted target. |
| Lavafront 58, 66 and Cinderhold 67–74 | Scouts watch the foothills. Sentries guard 67, crews tend the cistern at 70, soldiers muster at 71 and drill at 72. | Respect the closed gate. Keep the village roster and garrison duties intact. Sector 99 keeps its special encounter rules. |

### Story and specialty assignments

Keep the existing order, eligibility, rotations and decline rules. An old appointment takes priority until settled. Resolve Kite and the Sage once across their different stories. Use Harbor Gates (1) for a home-gate meeting if the player has no village.

| Source | Locations and duties |
|---|---|
| [Reckonings](../../shinobij.client/src/data/story-reckonings.ts) | Keep Elder Vanta and Mira Volt at 1, Toma Reed and Elder Mori at 9, Nyx and Shade Master Iro at 17, Elder Sova and Captain Yura at 26. Give Kite Harrow one meeting at the player's home gate. |
| [Road stories](../../shinobij.client/src/data/story-road-events.ts) · early | Pell Marrow reports border smoke at 14. Instructor Havek teaches on the north road at 36. Oren Slate checks rubbings at 44. Serel watches the flats at 53. Sefa counts arrivals at 31. |
| Road stories · middle | Emissary Corvane waits at the junction at 45. Kite Harrow watches the convoy at 38. Registrar Corin Vell checks the toll approach at 39. Anji Vesk waits at the cold saddle at 59. Proctor Hasse supervises drills at 40. |
| Road stories · late | Corvo Latch trades information on the ring road at 51. The Wandering Sage checks chalk marks at 44. Adjutant Denn brings orders to 36. Suma guides travelers to 46. Amra Tull reads the list at the home gate. |
| [Legacy emissaries](../../shinobij.client/src/lib/legacy-emissaries.ts) · disciplines | Storm-Caller Ryn reads storms at 4. Veil-Mother Suzu studies reflections at 23. Iron Disciple Daigo trains on the terraces at 40. Blade-Keeper Hana guards the pass at 29. |
| Legacy emissaries · field work | Duel-Broker Kesshi arranges duels at 46. The Hollow Warden watches 56. Lantern-Warden Mei keeps lanterns at 64. Mapless Ojii reads trails at 25. |
| [Rift reports](../../shinobij.client/src/data/hollow-rifts.ts) | Senna Graveward tends the memorial at 62. Scout Vessa observes from 44. Houndmaster Bel follows hounds at 16. Recorder Sann checks records at 50. Keeper Oru guards the shrine road at 56. Broker Nemo trades reports at 24. Kite Harrow watches the gorge at 38. |

### Ordinary travelers

Use these posts and short routes when an encounter is due. A route runs out and back one stop at a time. A name is available at only one stop in a window. If the assigned person is away, use a local job title and a distinct model for that encounter. Keep existing encounter rates and payouts. Keep Saji and Roku out of the general name pools.

| Job | Named assignments |
|---|---|
| Traders | Miko of the Pack carries cargo on 2 → 8 → 7. Suri Lantern-Hands supplies 64 → 56. Jin the Mule hauls produce on 61 → 40 → 41. Tama Roadstall serves 45. |
| Medics | Nurse Enka covers the docks at 2. Field Medic Ren serves the border on 34 → 35. Old Stitch treats ash burns at 60. Sister Koma tends pilgrims at 15. |
| Trackers | Ibo the Tracker checks 10 → 11. Kana Reed-Eyes follows marsh signs on 5 → 6. Old Pawprint reads the snow at 27. Shin of the Bent Grass follows 63 → 25. |
| Pilgrims | Brother Yuki tends lamps at 31. Brother Mibu visits 56. Wandering Aki walks 17 → 23. Old Doteki rests at 15. Keep these identities separate from Sister Yuki and Caravan-master Doteki. |
| Errand givers | Hermit Kaede receives travelers at 12, The Grey Ascetic at 32, Master Tobei at 44 and Sister Uzune at 64. Their errands concern local tracks, surveys and road work. |
| Gamblers | Miraa the Sly plays at 24, Old Tatsu at 8 and Kael of Sixes at 52 during public hours. |
| [Fishing and mining](../../shared/resource-nodes.ts) | Nao of the Long Line fishes 18, Reed-Hat Sora 6, Old Net Kiyo 2 and Tide-Reader Mio 22. Old Ganzo Ironhand works 29, Gravel-Tooth Benzo 38, Seam-Boss Tetsu 58 and Pickaxe Hiru 10. Leave approaches free. |
| Patrols | Storm Road Patrol covers 1 → 8. Ashen Border Patrol covers 9 → 10. Frostfang Scout covers 26 → 35. Moonshadow Sentry guards 17. Use local unit titles elsewhere. |
| Bandits | Kano Two-Blades watches the gorge at 38, Genta Red-Sash the crossroads at 45, Saito the Cinder the foothills at 58, Renga of the Waste the scrub at 53 and Hibiki the Restless the saddle at 59. |
| Night encounters | Sumi of the Unlit Road haunts 55, Hollow-Moon Kaito 23, Nightjar Reiko 20, Oboro Three-Shadows 19 and Tsukika the Quiet Blade 64. Preserve the darkness window. |

Preserve existing routes for Tetsu, Nao, Gen and Sumi. Tie courier, tracker, Academy, mercenary, weekly boss, contract hunter and Kagero appearances to their delivery, trail, lesson, deployment or pursuit. Keep beasts near cover and rift creatures near active disturbances. Never use these roles to fill an empty slot.

## Quest and mission access

The [shipped catalog](../../api/quests/_catalog.ts) contains 53 Coast lines with 346 stages, plus the 10 stages of The Shuttered Boat on the home map. The assignments below cover that snapshot. At runtime read the [current quest view](../../api/quests/_views.ts) and the player's accepted missions. A future quest should receive the same protections automatically.

### Place the objective first

1. Reserve the current step for **every active line** before filling any optional spot. Keep full access with three lines active and a faction job underway. Tracking one line highlights it without hiding the others. Preserve unlocked offers and claims when a different line uses the same keeper.
2. Use the actual building, room, station, gathering site, delivery point or fight for the step. Show the contact's name, the site and the sector. Keep the approach and a path from each usable entrance clear through the entire animation. If the path would close, shorten the walk or use an in-place gesture.
3. Keep a named keeper available throughout the shift, including rain, night and scene reloads. A doorway marker can lead inside to the same keeper. The broker card can use that person's portrait. Draw one physical person. A quest action stays selectable even if a decorative figure loses its spot.
4. A shared person has one conversation with separate, titled actions. Preserve the exact quest ID, stage, choices and fight ID behind each action. Completing one fight must leave other valid encounters available. A dismissed or lost fight returns to its own step. Resolve hand-ins and claims through the [quest engine](../../api/quests/_engine.ts), including materials reserved by another active line.
5. On accept, advancement, abandonment, claim, reconnect or a change in access, refresh directions from the server. Keep pending choices at their existing scene and ready claims in the journal. A visual change adds no required trip, pledge, faction boss fight or waiting period.

### Protect the crossing and main story

These are objective stops in story order. Navigate between them using open trails. Keep all intermediate checks, recipes and dialogue in the catalog.

| Line | Where a player needs access |
|---|---|
| The Shuttered Boat | At level 75, direct the player to the Sage and Funade at Western Piers. Keep the duty house at 7 available for deliveries, crafting and the final return, the lookouts at 5 and chart runner at 3. Claiming opens the boat and Saltstair. |
| First Footing | Urabe at the slip (101), the gate and patrol (107), cord (102), the stand-down order (105), then Iwao (107). His Barracks role at 104 follows completion. |
| Bitter Tide | Orito (105), supplies (106, 103), vial (105), tallies at the garrison (107), return to 105 and confront Nigami at 107. Keep the landing patrol available for other lines afterward. |
| Mirror Hold | Hagino (113), steps (111), supplies (112, 114), ink (113), cache and couriers (119), then Minawa (114). |
| Beast Bond | Kusabi (120), tether (128), thorn and links (125, 128), garrison clues (126), snare (128), approach (127) and Tazuna (126). Reserve all three floors of clues at 120 and both at 126. A wrong knot must let the player revisit the hoist. |
| Rime Lock | Haizumi (136), gate (138), materials (133, 139), crafting (136), witness (137), then Kogarashi (138). Keep the watch boy's scene separate from the Whitemane hunt. |
| Twin Ward | Start with Orito at **105**. Protect 147, 148, supply sites 142, 143 and 145, both workshop recipes at 144, the bell at 141 and Futae at 148. Claiming unlocks the last garrison. |
| The Unmoored | Start at **105** again. Keep the guards at 149, supplies at 142 and 143, all three workshop recipes at 144 and Nanashi at 150. The Throne has its own entrance and eligibility. |

**Prevent a progression dead end.** The main path through Rime Lock gives 12 marks. Twin Ward needs 16 and The Unmoored needs 22. [Orito's journal advice](../../shinobij.client/src/lib/coast-mark-advice.ts) identifies an available source of marks when the player falls short. For example, The Boatwright’s Tools I–III add six, bringing 12 to 18 and then to 22 after Twin Ward. This route works without a clan. Tales, regional Rounds and daily faction jobs cannot fill a marks shortfall. Respect the [crossing rules](../../api/_coast-admission.ts), including the second dock at 116 after The Uncounted I and the seal on 150.

### Keep the eight Coast counters staffed

| Keeper and exact post | Lines served | Placement constraint |
|---|---|---|
| Urabe · Boatwright’s Slip 101 | 6 | Keep the joiner’s bench available for First Footing, all three Boatwright’s Tools quests, The Shoal Toll and The First Pattern. Forge Hall handles faction business. |
| Orito · Record House 105 | 17 | Preserve the main story, Raise the Clan Gate I–III, both Saltstair and Hushcrown Rounds, The Standing Record, The Unsent Letter and The Second Bell. The Stair Houses have separate entrances. |
| Ashigara · The Hound Trace 109 | 4 | Keep Untamed Coast I–III and The Old Collar at the trace. The Beast Sanctuary handles faction business. Preserve lure deliveries at 110, 130 and 137. |
| Hagino · Relay House 113 | 6 | Keep Mirror Hold, Brackwater Rounds and The Last Sounding at the dispatch desk. Keep Relay Ford's expedition entrance clear. |
| Ukishi · Defector’s Quay 116 | 5 | Keep The Uncounted I–III, A Packet for No One and The Last Docket at the quay. The Hidden Archive and boat landing share this sector. |
| Kakeya · Smugglers' Den 119 | 3 | Combine the broker and The Folded Cut I–III at the Den. The Courier’s Cache serves other lines. At 118 distinguish the Watch checkpoint for these missions from the Watch Post used by Ukishi and Hagino. |
| Kusabi · The Hollow Sentinel 120 | 6 | Keep Beast Bond, Briarwood Rounds and The Runner’s Cord available here even though the post is in Brackwater. The Runner’s Cord ends at the Witness Shrine (122). |
| Haizumi · Ember Assay House 136 | 6 | Keep Rime Lock, Whitecrown Rounds and The Kept Ember at the assay counter. Allow room duties and the quest hand-in on the same visit. |

### Shared locations and exceptions

- **Faction introduction.** [The Standing Record](../../api/quests/_coast-standing-record.ts) visits Orito at 105, Urabe at the slip, Iwao's sector 104, Ashigara at the trace and Orito again. Reaching 104 is enough for that step. Never add five boss visits or demand a pledge.
- **Two quests, one opponent.** The Uncounted II and The Folded Cut II both use Kazoe at 124. Keep one visible Kazoe, with a separate fight action for each valid stage. Verify both completion orders and the choice-dependent variant. Check the same principle at 118 with Kagitori. A generic sector-based fight marker must never put a checkpoint fight at the Watch Post.
- **Clan missions.** Keep the founding steps at plot 108 and crafting at 105. Honor the active Landing, tier and clan membership checks. If paused, show the existing reason and preserve progress. A new clan steward cannot substitute for the required Landing.
- **Recurring work.** Preserve all [20 regional Rounds](../../api/quests/_coast-rounds.ts), including the final tier's regional story requirement and faction credit at claim. Keep [daily jobs](../../shared/coast-faction-jobs.ts) separate from story slots. An ordinary patrol, land contest, expedition and quest encounter can share a sector. Credit only the activity the server recognizes.
- **Workers and rooms.** Reserve all five [fieldwork routines](../../shared/coast-work.ts) and 16 [room duties](../../shared/coast-room-duties.ts). Check the net mender at 104, quay hand at 116–117, ford keeper at 121, pass courier at 140 and grit sorter at 144. A duty, a clue and a quest can use the same room without displacing each other.
- **Home missions.** Keep Explore usable for the [built-in field missions](../../shinobij.client/src/data/missions.ts) at 18, 32, 47, 58 and 60. Follow accepted custom targets and the existing festival remap. After exploration, direct outstanding raids to eligible enemy village outskirts, then return to the Mission Hall for claim. Keep hunt targets, delivery contacts, active rifts and story objectives reachable independently of the decorative roster.

## Five Coast factions, five bosses

Keep the [brokers](../../shared/coast-cast-portraits.ts) in charge of introductions, pledges, shops and jobs. Give each faction a named field boss who answers for its crews. The boss is a person you can find at headquarters, with a specific concern out on the road. These names belong only to the Coast.

| Faction and headquarters | Broker and existing crew | Faction boss | Cinderhold model ID | What the boss does |
|---|---|---|---|---|
| Broken Banner · Harbor Barracks 104 | Iwao, scout and sentry | **Yorito, Captain of the Last Watch** | `renji` | Checks the watch roster and sends relief to the exposed landing at 108. |
| Iron Sovereigns · Forge Hall 101 | Urabe, smith and artificer | **Kanetsu, Master of the Slip** | `riven` | Inspects hull fittings and follows the iron supply back to 103. |
| Wild Ascendants · Beast Sanctuary 109 | Ashigara, beast keeper and tracker | **Yobane, Keeper of the Pack** | `roy` | Checks the returning hounds and asks which tracks lead toward 110. |
| The Nameless · Hidden Archive 116 | Ukishi, scribe and exile | **Sumiha, Keeper of Lost Names** | `reika` | Compares the quay count with the missing pages from 124. |
| Black Veil · Smugglers' Den 119 | Kakeya, smuggler and gambler | **Nokiba, the Quiet Hand** | `virath` | Reconstructs a seized delivery from what the runner saw at 118. |

[Faction bosses](../../api/quests/_coast-leaders.ts) stand near their headquarters. Choosing one opens its briefing and the broker's services. Iwao meets the player at the garrison during First Footing. His Barracks role and Yorito become available after that introduction. Each boss reacts to a local story milestone. The expedition champions, Warlord trials, Throne and quest fights retain their existing requirements and rewards.

Only these five bindings use [Cinderhold art](../../shared/cinderhold-world-models.json) for Coast leadership. The [model manifest](../../shinobij.client/scripts/sector-model-pins.ts) resolves the versioned assets. The Coast identity supplies the name, title, portrait and briefing. The village roster and combat data stay independent.

## Coast staffing by sector

The [Coast roster](../../api/quests/_coast-residents.ts) includes 34 new residents. Keepers, leaders, workers, regional specialists and story appearances use the [sector geography](../../shared/coast-world.json) and [quest locations](../../api/quests/_catalog.ts). The following table gives each sector's purpose. Access, story choices, work progress and the active stage determine which people are present.

### Saltstair Landing

| Sector | Work and visible consequence |
|---|---|
| 101 Saltstair Slip | Urabe receives arrivals at the slip. The smith works at Forge Hall while the artificer checks repairs. |
| 102 Wrack Strand | A salvage sorter separates usable timber from wreckage and points to the slip. |
| 103 Splitstone Seam | A Sovereign inspector marks loads fit for Kanetsu's hull fittings. |
| 104 Needle Shoal | Keep the fisher, net mender and basket carrier by the water. Sabiro appears during the slip wrecking investigation. The Banner watches the Barracks. After the toll ends, the catch goes up the stair. |
| 105 Record House | Orito handles standing. Keep the six neighbors in their existing street and rooms. Their accounts reflect whose names were restored. |
| 106 Woundroot Bank | A field medic checks roots for the landing's injured and directs gatherers away from trampled ground. |
| 107 Unmoored Garrison | Stage the Unmoored Patrol, Iwao and Nigami in quest order. Afterward, the empty posts explain the expedition entrance. |
| 108 Clan Landing Plot | A surveyor checks the boundary before construction. Switch to a lookout once the hall needs protection. Bring in Kuiuchi, Tsuketa and Semeguchi only on their founding quest steps. |
| 109 The Hound Trace | Ashigara reads signs. The keeper tends recovering animals. The tracker sets out through 106 toward 110. |
| 110 The High Sill | Follow spoor to Old Brinejaw. After the hunt, the tracker checks whether the trail is clear. Keep contest sites open. |

### Brackwater Fields

| Sector | Work and visible consequence |
|---|---|
| 111 The Brine Steps | A refit hand checks returning hulls and sends damaged fittings to 101. |
| 112 Sedgeglass Run | An ink gatherer bundles seed for the Archive and recognizes its sealed parcels. |
| 113 The Reed Relay | Hagino sorts dispatches and directs expeditions. Use the same contact for the shop within a run. |
| 114 Glasswake Shelf | Leave the pool quiet for Minawa. A relay observer returns once the crossing is cleared. |
| 115 Pitchwrack Strand | A pitch gatherer waits off the drift while Yaniko holds it and resumes collection afterward. |
| 116 Low Water Quay | The quay hand measures water. Ukishi handles passage. The scribe protects the register while the exile watches for Moyai on the warden's step. |
| 117 The Sounding Ledge | Follow the quay hand's sounding task to the pool. A wreck watcher marks the safe return. |
| 118 Reedwatch Rise | A Watch clerk counts seized loads. Kagitori appears for the checkpoint confrontation. |
| 119 The Folded Cut | Kakeya handles bargains. The gambler keeps the table. The smuggler watches the cache for the Unmoored Courier. |
| 120 The Hollow Sentinel | Kusabi checks travelers entering the deepwood and points toward the next safe crossing. |

### Briarwood Deep

| Sector | Work and visible consequence |
|---|---|
| 121 Antlerwash Ford | The ford keeper reads overlapping tracks and leaves the safer bank marked after the job. |
| 122 The Witness Cedars | A caretaker tends the shrine and remembers which travelers came through. |
| 123 The Split Keel | A timber grader checks the fall after Hazeru is gone. Before then, cut stumps tell the story. |
| 124 The Sunken Record | Kazoe holds the ruin during the relevant step. An Archive copyist later checks the damaged roll. |
| 125 Briar Spindle | A sanctuary scout checks broken thorns for trapped animals. |
| 126 The Leash Ward | Tazuna controls the garrison. A rescue handler checks empty pens after the fight. |
| 127 Stillfang Mere | Keep the water's edge quiet for animal sightings. A handler observes from cover. |
| 128 The Broken Collar | A keeper collects broken tethers and points to the scent trail at 130. |
| 129 The Foldwood Path | A Veil runner watches the fork when the quest couriers have moved on. |
| 130 The Hushward Steps | Leave the scent stone clear for Thornmother. The tracker returns to verify the trail afterward. |

### Whitecrown Passes

| Sector | Work and visible consequence |
|---|---|
| 131 The Horned Rim | A climbing guide checks footing near the expedition entrance. |
| 132 The Garrison Ascent | A Banner scout counts dispatches coming up from 107. Keep courier encounters on their steps. |
| 133 Whitevein Cut | A seam worker separates samples for Haizumi. |
| 134 The Wind Register | A clerk checks the pass roll and explains why the Archive needs witnesses. |
| 135 The Tilted Tarn | A shore watcher checks the ice before sending carriers on to the assay house. |
| 136 The Cinder Assay | Haizumi compares samples and directs travelers to the Wind Collar. |
| 137 The Listening Saddle | Keep the watch boy's story timing. Whitemane owns the hunt. Let silence signal danger before the sighting. |
| 138 The Rime Gate | Kogarashi holds the gate on the quest step. A relief sentry takes the watch afterward. |
| 139 The Split Needle | A witness watches for the party coming from the cairn. Change the report once they cross. |
| 140 Sillward Traverse | Keep the pass courier's sightline task. Show the waiting families only during their existing crossing and Sekimori on his step. |

### Hushcrown Heights

| Sector | Work and visible consequence |
|---|---|
| 141 Bellroot Verge | A bell tender listens for arrivals and points out the trial entrance when available. |
| 142 The Red Underbough | A root gatherer sorts material for the remakers. |
| 143 Splitvein Ridge | A prospector checks the seam below the breach. Leave the trial approach clear. |
| 144 The Remakers’ Steps | Keep the bench worker and grit sorter. Their sample task and conversation share a single worker. |
| 145 Pool of the Second Sky | A watcher studies the reflection from the bank. Keep the Covenant approach quiet. |
| 146 Windfast Shelf | A landing steward checks moorings when the plot is occupied. Leave the unclaimed site open. |
| 147 Keelroot Saddle | A route guide compares the path from 123 with the descent and directs climbers to the marker. |
| 148 The Double Watch | Futae commands the post on the relevant step. A relieved guard later reports the change of watch. |
| 149 The Unheard March | Use the Hushcrown Guard and its existing patrol pressure. Keep civilians away from the final approach. |
| 150 The Last Crown | Give Nanashi the garrison scene. Keep the Throne encounter separate and let the approach fall quiet after the confrontation. |

**Example of a connected story.** At 104 the fisher says a third of the catch goes up the stair. At 105 the cook explains why the soup is thin. After The Shoal Toll, the basket carrier takes fish away from the shore, the cook has a full kettle and Yorito can tell the player where the next watch is needed. The same three people make progress visible without another quest marker.

## Regression checks

- [Home contacts](../../shinobij.client/src/lib/world-contacts.test.ts) cover appointments, one-body meetings, held objectives, accessibility on crowded boards and the road errand fallback. [Road duties](../../shared/road-duties.test.ts) check routes and uniqueness over successive shifts.
- [Field positions](../../shinobij.client/scripts/coast-posts.test.ts) exercise all 50 Coast sectors against the walkable masks, exits, approaches, job tiles and building signs. They also check both ends of each walk for long pauses and compare fallback images over eight patrol rotations. [Leader and shared encounter tests](../../api/quests/_coast-posts.test.ts) cover model identities, access and both orders for a shared opponent.
- [The pet guide browser tests](../../shinobij.client/e2e/pet-mentor-guide.spec.ts) cover the lesson, the epic, the Record House and directions. [The Coast browser tests](../../shinobij.client/e2e-live/coast-world.spec.ts) exercise the atlas, the slip, Forge Hall, the checkpoint and Chronicle Ruin against the local server.
- At the Watch checkpoint (118), carrying neither the order nor the seal directs the player to recover the seal from an Unmoored Patrol. At Chronicle Ruin (124), two active fights with Kazoe share one figure and retain two titled actions. Check those cases whenever a quest changes its site or opponent.

See also the [wanderer plan](../sector-wanderers-plan.md) and [Coast plan](../coast-of-exiles-plan.md).
