# Gear schematic art

Painted icons for the gear schematics (docs/plans/gear-schematics-plan.md, Part B
and C1): the four basic schematics, the four Inscribed ones, the Stat Seal, and
the three armor pieces that had no art (rare gloves, epic feet, epic gloves).

Every icon is 320x320 WebP on transparency, in `public/items/`.

| File | What it is |
| --- | --- |
| `schematic-rare-v1.webp` | Basic rare schematic (blue ribbon) |
| `schematic-epic-v1.webp` | Basic epic schematic (purple ribbon) |
| `schematic-legendary-v1.webp` | Basic legendary schematic (gold ribbon) |
| `schematic-mythic-v1.webp` | Basic mythic schematic (red ribbon) |
| `schematic-<tier>-inscribed-v1.webp` | Inscribed schematic of that tier (gold seal) |
| `schematic-<rare, epic, legendary>-armor-v1.webp` | Basic armor schematic (cuirass drawing) |
| `schematic-legendary-armor-inscribed-v1.webp` | Inscribed legendary armor schematic (gold seal) |
| `schematic-stat-seal-v1.webp` | Stat Seal (jade seal stamp) |
| `shop-rare-gloves-v1.webp` | Rare Handwraps, to match the rare armor set |
| `shop-epic-war-sabatons-v1.webp` | Tempered War Sabatons |
| `shop-epic-war-gauntlets-v1.webp` | Tempered War Gauntlets |

The ribbon colour is the tier colour the rest of the UI uses: blue, purple, gold, red.

## How they were made

Rendered on the Higgsfield website with Seedream 4.5 on the plan's Unlimited
mode (no credits), 2K, 1:1, as 2x2 sheets on a flat pink backdrop. Prompts and
source file names are in `art-v1-provenance.json`. The source sheets are about
6 MB each and are not kept in git.

`cutout-cells.py` cuts a sheet into its icons:

    python cutout-cells.py sheet.png out_dir 2x2 name1,name2,name3,name4

It works per cell and keys the backdrop only where it is connected to the cell
border. The woodcutting `cutout.py` splits by connected object and expects true
#FF00FF, so it would split a pair of gloves in two and leave this backdrop in.
