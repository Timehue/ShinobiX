# The land between the sectors: a plan for a living ninja world (2026-12-22)

## What went wrong so far

- The sector paintings are now the base, kept where they are. Between them sits a lot of
  filler terrain that no one designed: grass, rock and forest.
- Earlier passes placed one object per spot: a "ruin" was one grey box, and a "battleground" was
  a few posts. The painter turned those into one building or a few stones. That is the
  bare-minimum result the owner called out.
- The fix is not more objects. Each place needs to be **composed of many parts that
  tell what happened there**, and the places have to be close enough together that the
  player always has something in view.

## What the research says, and the rule each finding becomes

| Finding | Rule for this world |
|---|---|
| Environmental storytelling ("what happened here?"): a space is staged so its parts are read together as one event (Smith & Worch). | Every set piece has a **story line** and **8–30 parts** arranged to show that story. No set piece is a single object. |
| Keep 2–3 points of interest in view at all times. In a top-down game the camera can't see far, so use spacing and variety instead of tall landmarks. | At PC zoom (about 21×12 tiles on screen) there is always one **major** set piece in view or at the edge, plus 2–4 **minor** ones. A major lands about every 20–24 tiles and a minor about every 6–8. |
| POI diversity: players need a different reason to go to each place. | No two neighbouring majors are of the same type. Each region uses at least 6 different types. |
| "Points and lines": roads are the lines, and events sit along them and lure the player off them. | Every major has a **footpath** to a road. Minors sit along the roads (wayside shrines, wrecked carts, a fallen messenger's bag). |
| Real feudal landscapes: post towns (main inn, notice board, right-angle turn), castle towns, mountain passes on stone paths through cedar, rice terraces. | The road network gets a **wayside layer**: post stations at crossings, stone-paved passes with cedars, terraced fields near villages. |
| Real battlefields: two head mounds (east and west), lords' camp sites on hills marked with flags, a memorial stone, a small Kannon temple built later on a mound, an open killing field between them. | An **old battlefield** is a whole valley: two camps on opposite rises, a churned field between them, mounds, a memorial, and a later shrine. It is not a few posts. |
| Ninja villages: houses with traps and hidden stairs, escape tunnels, a throwing range, a shrine for ninja who died nameless. | Hidden ninja hamlets and their ruins use those parts. |
| Sacred and feared places: mountains held to be gates to the underworld, cursed villages, abandoned settlements. | Each biome has one or two **uncanny** set pieces (an ash-field gate, a sealed village, a cursed wood). |

## Set piece catalogue

Footprints are in tiles. Each entry lists its parts, so the blockout and the prompt can name them.

### Majors (radius 6–10)

1. **Abandoned village.** 8–14 houses with fallen or burnt-out roofs. Overgrown lanes between them, a
   dry well, a collapsed gate, a broken palisade, fields gone to weeds, a toppled shrine, and one house still
   standing. Story: emptied by war or plague. Variants: burnt, flooded, snowed-in.
2. **Ancient battlefield.** A valley with two war camps on opposite rises (palisade rings, torn banner
   poles, a command tent frame), a churned field between them full of broken spears, shields and helmets,
   a wrecked siege tower or ram, craters and scorch marks, two burial mounds, a memorial stone, and a small
   later shrine on one mound.
3. **Ruined castle or fort.** A stone base with a stepped wall and a broken keep. A moat, part dry and
   part reed-choked, a fallen gatehouse, scattered roof tiles, and a siege camp outside.
4. **Overgrown temple complex.** A main hall missing its roof, a pagoda with its upper tiers gone, a bell
   tower with the bell on the ground, a stone lantern avenue, a torii line up the slope, and moss graves.
5. **Fallen colossus.** A giant statue (a guardian or a sage) broken across the ground, with its head
   half-buried. A shrine built against it and pilgrims' offerings around it.
6. **Hidden ninja hamlet ruin.** Trap houses with hidden pits, a collapsed escape tunnel mouth, a
   throwing range with rotted targets, a lookout tree platform, and a shrine to the nameless dead.
7. **Sealed or cursed village.** A village ringed with rope and paper charms, with stone guardians at every
   lane mouth. No life, and a scorched seal circle at its centre.
8. **Old mine or quarry.** Cut terraces, a timber headframe, rail tracks, abandoned carts, spoil heaps, a
   collapsed shaft, and workers' huts.
9. **Great ruined bridge.** A broken stone or wooden bridge over a gorge or river. A ferry with a rope line
   replaces it, and there is a toll hut.
10. **Burial valley.** Rows of keyhole-shaped burial mounds with moats, haniwa figures, and a stone
    chamber broken open.
11. **Monster lair aftermath.** A giant claw-scarred clearing, flattened trees, bones, a shattered
    cage, and abandoned hunter camps.
12. **Battle-scarred jutsu site.** A huge crater or a split boulder from a legendary duel, with glassed
    sand, a frozen lake, or an ash ring, depending on biome. A memorial and visitors' trail.

### Minors (radius 1.5–4)

Wayside shrine, jizo row, wrecked cart with spilled crates, roadside graves, stone lantern pair, bandit
camp, hunters' lean-to, charcoal-burner's kiln, abandoned watchtower, toppled torii, hot spring pool,
woodcutters' clearing, rice terrace patch, fishing weir, beehive frames, signpost cairn, messenger's
fallen horse, old training post ring, offering tree with paper strips.

### Biome mix (majors)

- **Central grassland and hills:** battlefield, abandoned village, ruined castle, fallen colossus, burial valley.
- **Forest:** overgrown temple, ninja hamlet ruin, cursed village, monster lair.
- **Snow:** snowed-in village, frozen battlefield, ruined fort, ice-split jutsu site.
- **Volcano and ash:** mine, ash-field gate (an uncanny site with stone cairns and pinwheels), burnt village, glassed crater.
- **Shadow:** cursed village, burial valley, sealed temple.
- **Water and coast:** ruined bridge, flooded village, wrecked ship hulks, fishing weirs.

## Placement

1. Free land is everything outside the 18×18 sector paintings, at least 2 tiles from roads and water.
   The free-land map (`.ci-evidence/world-3d/world/zones.png`) shows this is most of the map.
2. Majors go first. One major per free area about 20–24 tiles across, chosen by biome, with no repeat type
   next to its neighbours. Each gets a footpath to the nearest road.
3. Minors go next: along roads every 6–8 tiles of road, and inside the gaps between majors.
4. Each major is placed and drawn as a whole. A major that does not fit is moved or shrunk, never dropped
   silently; the planner reports every one.
5. Sectors keep their own paintings. A set piece may touch a sector's outer shoulder, for example a battlefield
   whose camp overlooks the road into a sector, but never covers the painted sector itself.

## How it is drawn

1. **Blockout kit.** Each major is built in Blender from a kit of parts, not one shape: house shells with
   broken roofs, wall runs with gaps, palisade posts, banner poles, spear clusters, mounds, craters, carts,
   and torii. Parts are colour-coded by material, so the painter can tell wood, stone, earth and cloth apart.
2. **Per-window prompt.** The fixed style part is shortened to about 260 characters. The rest names each set
   piece in that window by position and story, for example: "Upper left: an abandoned village, roofs
   fallen in, weeds in the lanes. Centre: an old battlefield, two camps, broken spears, burial mounds."
   This stays within the 500-character box.
3. **Guides.** The sector paintings are pasted in as now. The set pieces come from the blockout.
4. **Review.** Before a window is accepted, each set piece in it is checked by eye: does it read as what it
   is meant to be, and does it have enough parts? The road and position checker still runs.

## Pilot, then rollout

- **Pilot:** the strip around North Reach (36) and Crossway Hills (37), three windows. It holds one
  abandoned village, one old battlefield, and a mountain pass with a wayside shrine, plus minors along the
  road. The three terrain-only windows painted before this plan are discarded.
- Review at real PC and phone size, with a starter model in frame. Roll out only if each set piece reads as
  what it is.
- Then region by region, with a sheet of every set piece per region for review.

## Walking and sorting

- Walk masks are being remade anyway. Footpaths to majors become walkable, so the player can actually
  enter the village and walk the battlefield, not just pass it.
- Upright parts (walls, houses, banner poles, statues) get cut-outs, so the player goes behind them, as
  the sector art does now.

## Sources

- [Environmental Narrative: Your World is Your Story (GDC Vault)](https://gdcvault.com/play/1012712/Environmental-Narrative-Your-World-is)
- [Framing and centering: directing player attention in open 3D worlds](https://gamedeveloper.com/design/framing-and-centering-directing-player-attention-in-open-3d-worlds)
- [Josh Sawyer Q&A on landmarks in top-down games](https://rpgcodex.net/forums/threads/josh-sawyer-q-a-thread.112946/page-102)
- [How to make an exciting open world: the POI diversity rule](https://medium.com/my-games-company/how-to-make-an-exciting-open-world-the-pois-diversity-rule-90de6d748eac)
- [How Nintendo solved Zelda's open world problem](https://gmtk.substack.com/p/how-nintendo-solved-zeldas-open-world)
- [Five shogun roads](https://www.wanderlustmagazine.com/inspiration/follow-the-five-shogun-roads-for-a-unique-insight-into-japans-history-and-culture/)
- [Nakasendo Way](https://www.nakasendoway.com/topics/)
- [Touring the Sekigahara battlefield](https://samuraihistoryculture.substack.com/p/touring-the-sekigahara-battlefield)
- [Sekigahara (Wikivoyage)](https://en.wikivoyage.org/wiki/Sekigahara)
- [Koka Ninja Village](https://www.mlit.go.jp/tagengo-db/en/R6-00380.html)
- [Japanese haunted towns](https://www.wikipedia.com/wiki/Japanese_haunted_towns)
